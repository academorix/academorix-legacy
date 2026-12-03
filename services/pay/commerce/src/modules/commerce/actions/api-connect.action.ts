import {
  academorixPayFee,
  CONNECT_COUNTRIES,
  CONNECT_COUNTRY_UNAVAILABLE_KEY,
  isSignupCountry,
  localDateIn,
  payFeeBpsFor,
  timezoneForCountry,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, pgArrayLiteral } from "@academorix/db";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { config, identity, tenancy, verification } from "~encore/clients";
import { envConfig } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { requireEnrolledSecondFactor } from "#lib/step-up";
import { requireStepUpFor } from "#lib/step-up-policy";
import { authAs } from "#lib/synthetic-auth";
import { connectCountries, connectCountryOn } from "../functions/connect-countries.function";
import { resolveIssuer } from "../services/issuer.service";
import { stepUpReaders } from "../services/step-up-readers.service";
import { DERIVED, tenantRoot, userActor, writeOp } from "../services/op.service";
import { getOrm } from "../../../database/orm";
import { payoutsCsv } from "../functions/payouts-csv.function";
import { recordAudit } from "../functions/report-audit.function";
import { me, read, readScoped, staff } from "../services/shared.service";
import {
  connectClientId,
  isProduction,
  paymentProviderFor,
  isSandboxTenant,
  sandboxRoutingOn,
  type ChargeAccount,
  type ConnectAccountState,
  type ConnectPayout,
  type PayoutBank,
  type PayoutDetails,
  type PayoutFailureCode,
  type PayoutSchedule,
  type PayoutTransaction,
  type PayoutTransactionKind,
  PAYOUT_REF,
} from "../services/stripe.service";

/*
 * Academorix Pay — Stripe Connect (decision D6, direct charges since 2026-10-15, ADR 0006). Each
 * academy gets one connected account (full Stripe Dashboard, the academy pays Stripe's fees,
 * Stripe carries negative-balance losses); the owner / finance finishes onboarding on Stripe's
 * hosted page (an Account Link), and the account's flags come back through `GET …/connect`
 * (refreshed from Stripe) and the signed `account.updated` webhook (webhook.ts).
 *
 * Once the account can take charges, every card payment is a DIRECT charge on it — the academy is
 * the seller — with Academorix's `application_fee_amount` (`chargeAccount`, used by pay / dunning
 * retries / card setup). Before that, card payments land on the platform account outside
 * production only; production refuses them. The merchant wallet is the ledger's `cash` account
 * (card payments in; Academorix's fee, Stripe's fee, refunds and payouts out —
 * `GET …/connect/balance`); payouts are mirrored from the signed `payout.paid` / `payout.failed`.
 *
 * `finance.manage`. Ids and flags only: no identity documents reach us. The one bank detail shown
 * is the payout account's last 4 and bank name (+ the payout schedule), read from Stripe per
 * request (`PayoutDetails`), never stored, never logged, never cached. The two reads that carry
 * it in full (`…/connect/payouts`, `…/connect/balance`) and the three writes (`…/onboarding`,
 * `…/oauth-link`, `…/oauth-complete`) are tagged `financial`: an operator in a support session is
 * refused. The status read (`GET …/connect`) is not (CN-15): it answers a support session without
 * the payout bank or schedule.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface ConnectStatusWire {
  connected: boolean;
  /** `acct_…` masked to its last 4. */
  accountRef: string | null;
  country: string | null;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  /** Stripe requirement keys still due (e.g. `external_account`); empty once onboarded. */
  currentlyDue: string[];
  /** not_started → onboarding → restricted (submitted, not yet enabled) → active. */
  state: "not_started" | "onboarding" | "restricted" | "active";
  /** Capabilities paused or at risk: submitted but not enabled, or enabled with details due again. */
  paused: boolean;
  updatedAt: string | null;
  /**
   * Can this academy take card payments at all? False when its country is not one where Stripe
   * Connect is available yet (`CONNECT_COUNTRIES`): the console hides "Connect Stripe" and says cash /
   * bank transfer recording still works. Only `connectStatus` computes it for the caller's academy.
   */
  cardsAvailable: boolean;
  /** The countries where Connect is offered (ISO alpha-2). */
  connectCountries: string[];
  /**
   * The payout bank account: last 4 and bank name, read from Stripe for this response only. Null
   * when not connected, no bank is attached yet, or Stripe was not read (`GET …/connect` and
   * `GET …/connect/payouts` read it; other responses carry null).
   */
  payoutBank: { last4: string; bankName: string | null } | null;
  /** The payout schedule (read only; changed on Stripe); null as for `payoutBank`. */
  payoutSchedule: PayoutSchedule | null;
  /** One payout bank per currency (last 4 and bank name), read as `payoutBank`; empty otherwise. */
  payoutBanks: PayoutBank[];
  /**
   * Why `payoutBank` is what it is (CN-17), so a failed read never reads as "no bank":
   * `read` Stripe answered (a null bank then really means none is attached), `failed` Stripe
   * could not be read, `withheld` the caller may not see it (no second factor, or a support
   * session), `not_read` this response does not read it (or the academy is not connected).
   */
  payoutRead: PayoutRead;
}

export type PayoutRead = "read" | "failed" | "withheld" | "not_read";

/** The refusal for a country without Stripe Connect: before any provider call. */
export async function assertConnectCountry(country: string): Promise<void> {
  if (!(await connectCountryOn(country)))
    throw withCode(
      APIError.failedPrecondition(
        "Card payments are not available in your country yet. You can still record cash and bank transfer payments.",
      ).withDetails({
        code: "connect_country_unavailable",
        messageKey: CONNECT_COUNTRY_UNAVAILABLE_KEY,
        country,
      }),
      "commerce_connect_country_unavailable",
    );
}

interface Row {
  account_ref: string;
  country: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  currently_due: string[];
  updated_at: Date | string;
}

const mask = (ref: string) => `acct_…${ref.slice(-4)}`;

export async function connectRow(em: EntityManager): Promise<Row | null> {
  const rows = await em.execute<Row[]>(
    `SELECT account_ref, country, charges_enabled, payouts_enabled, details_submitted,
            currently_due, updated_at
       FROM connect_accounts
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return rows[0] ?? null;
}

export function statusWire(r: Row | null): ConnectStatusWire {
  if (!r)
    return {
      connected: false,
      accountRef: null,
      country: null,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      currentlyDue: [],
      state: "not_started",
      paused: false,
      updatedAt: null,
      cardsAvailable: true,
      connectCountries: [...CONNECT_COUNTRIES],
      payoutBank: null,
      payoutSchedule: null,
      payoutBanks: [],
      payoutRead: "not_read",
    };
  const state =
    r.charges_enabled && r.payouts_enabled
      ? "active"
      : r.details_submitted
        ? "restricted"
        : "onboarding";
  return {
    connected: true,
    accountRef: mask(r.account_ref),
    country: r.country,
    chargesEnabled: r.charges_enabled,
    payoutsEnabled: r.payouts_enabled,
    detailsSubmitted: r.details_submitted,
    currentlyDue: [...r.currently_due],
    state,
    paused: state === "restricted" || (state === "active" && r.currently_due.length > 0),
    updatedAt: new Date(r.updated_at).toISOString(),
    cardsAvailable: true,
    connectCountries: [...CONNECT_COUNTRIES],
    payoutBank: null,
    payoutSchedule: null,
    payoutBanks: [],
    payoutRead: "not_read",
  };
}

/**
 * The status with the payout bank and schedule of this response (never stored). `state` says why
 * they are null when they are: by default `read` with details, `not_read` without.
 */
export function withPayout(
  w: ConnectStatusWire,
  p: PayoutDetails | null,
  state: PayoutRead = p ? "read" : "not_read",
): ConnectStatusWire {
  return {
    ...w,
    payoutBank: p?.bank ?? null,
    payoutSchedule: p?.schedule ?? null,
    payoutBanks: p?.banks ?? [],
    payoutRead: w.connected ? state : "not_read",
  };
}

/**
 * The payout bank of one currency (CN-17): the listed bank for it, or, when the provider listed
 * no banks per currency, the account's one bank. Null when there is none in that currency.
 */
export function payoutBankFor(
  p: PayoutDetails | null,
  currency: string,
): { last4: string; bankName: string | null } | null {
  if (!p) return null;
  if (!p.banks) return p.bank;
  const b = p.banks.find((x) => x.currency === currency.toLowerCase());
  return b ? { last4: b.last4, bankName: b.bankName } : null;
}

/** Store the flags of an Account object (status refresh or the verified webhook). */
export async function saveAccountState(em: EntityManager, s: ConnectAccountState): Promise<void> {
  await em.execute(
    `UPDATE connect_accounts
        SET charges_enabled = ?, payouts_enabled = ?, details_submitted = ?,
            currently_due = ?::text[], updated_at = now()
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND account_ref = ?`,
    [s.chargesEnabled, s.payoutsEnabled, s.detailsSubmitted, pgArrayLiteral(s.currentlyDue), s.id],
  );
}

/**
 * The Stripe account the caller's academy takes card payments ON (inside withTenant): its
 * connected account once it can take charges; else null — the platform account, which only
 * non-production environments use (the academy, not Academorix, is the seller).
 */
export async function chargeAccountRef(em: EntityManager): Promise<string | null> {
  const row = await connectRow(em);
  if (row?.charges_enabled) return row.account_ref;
  if (isProduction())
    throw coded.failedPrecondition(
      "commerce_card_payments_start_once_academy_s",
      "Card payments start once the academy's Stripe account is active",
    );
  return null;
}

/**
 * The Academorix Pay fee rate (bps) of an academy: its plan's `payFeeBps` (`payFeeBpsFor`), read
 * from tenancy (`planLimits`, the call people / iam / settings already make). No plan record is
 * the Starter rate; a trial is Pro's; read-only is Starter's.
 */
export async function payFeeBps(tenantID: string): Promise<number> {
  // A failed call is not an unknown plan: let it fail the payment rather than guess a rate.
  const p = await tenancy.planLimits({ authData: authAs({ tenantID, name: "Commerce" }) });
  return payFeeBpsFor(p.plan, p.status);
}

/** Academorix Pay: the direct charge of `amountMinor` — the academy's account and Academorix's fee. */
export async function chargeAccount(
  em: EntityManager,
  tenantID: string,
  amountMinor: number,
  /** The charge currency: a KWD / BHD / OMR fee must end in 0 like the charge. */
  currency?: string,
): Promise<ChargeAccount | null> {
  const accountRef = await chargeAccountRef(em);
  return accountRef
    ? {
        accountRef,
        applicationFeeMinor: academorixPayFee(amountMinor, await payFeeBps(tenantID), currency),
      }
    : null;
}

/** The academy's business country: its invoicing entity's, else AE. */
async function defaultCountry(a: ReturnType<typeof me>): Promise<string> {
  const root = a.grantedPaths[0]?.split(".")[0];
  const issuer = root
    ? await resolveIssuer(userActor(a), { path: root }, "AED").catch(() => null)
    : null;
  return issuer?.entity?.country ?? "AE";
}

/**
 * KYB before Academorix Pay (row 17.6, D4): the refusal for a first onboarding, or null to go on.
 * Only a NEW connected account is gated (one started earlier keeps onboarding), and only while
 * `pay.requireBusinessVerification` is on. A verified business never grants a role.
 */
export function kybGate(p: {
  required: boolean;
  hasAccount: boolean;
  verified: boolean;
}): string | null {
  if (!p.required || p.hasAccount || p.verified) return null;
  return "Verify the academy's business first (Settings → Payments → Business verification)";
}

async function assertKybForNewAccount(hasAccount: boolean): Promise<void> {
  if (hasAccount) return;
  // Both calls run as the caller (tenant from AuthData) and fail closed on an outage.
  const required = (await config.capabilityFlag({ key: "pay.requireBusinessVerification" })).on;
  if (!required) return;
  const { verified } = await verification.businessVerified();
  const refusal = kybGate({ required, hasAccount, verified });
  if (refusal) throw coded.failedPrecondition("commerce_api_connect_not_allowed_now", refusal);
}

/** Only our own app origins (https, or http on localhost for `encore run`) — never an open redirect. */
function checkUrl(u: string, field: string): string {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw coded.invalidArgument(
      "commerce_api_connect_invalid_input",
      `${field} must be an absolute URL`,
    );
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw coded.invalidArgument("commerce_api_connect_invalid_input", `${field} must be https`);
  return url.toString();
}

/** `GET /commerce/admin/connect` — the academy's Connect status, refreshed from Stripe when connected. */
export const connectStatus = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/connect",
    // Not tagged financial (CN-15): it moves no money and changes no bank or card details
    // (support AGENTS.md), so an operator in a support session can see where the academy's Stripe
    // step stands. The payout bank and schedule are dropped for that operator below.
  },
  async (): Promise<ConnectStatusWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      // The countries in force (the platform setting), not the code's seed.
      const full = {
        ...(await connectStatusOf(a)),
        connectCountries: [...(await connectCountries())],
      };
      // The payout bank follows the rule of GET …/connect/payouts: with no passkey or two-step
      // verification on the account the status still answers, without the bank and schedule.
      // An operator acting for this member in a support session never gets the bank or schedule.
      const wire = a.actingFor
        ? withPayout(full, null, "withheld")
        : await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled()).then(
            () => full,
            () => withPayout(full, null, "withheld"),
          );
      // Not connected and the academy's country has no Stripe Connect yet: the console hides the
      // Connect button and says cash / bank transfer recording still works.
      return wire.connected
        ? wire
        : { ...wire, cardsAvailable: await connectCountryOn(await defaultCountry(a)) };
    }),
);

async function connectStatusOf(a: ReturnType<typeof me>): Promise<ConnectStatusWire> {
  const row = await read(a, connectRow);
  if (!row) return statusWire(null);
  try {
    const provider = await paymentProviderFor(a.tenantID);
    const fresh = await provider.retrieveAccount(row.account_ref);
    const payout = fresh.payout ?? null;
    // The fake provider knows nothing a webhook set; keep what is stored then.
    if (provider.name === "stripe")
      return withPayout(
        statusWire(
          await read(a, async (em) => {
            await saveAccountState(em, fresh);
            return connectRow(em);
          }),
        ),
        payout,
      );
    return withPayout(statusWire(row), payout);
  } catch (e) {
    // Stripe unreachable: show what we last knew (the reason is logged, backlog E8), and say the
    // bank could not be read rather than that there is none (CN-17).
    warn("commerce: connect account refresh failed", {
      code: e instanceof APIError ? e.code : "error",
      reason: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
  }
  return withPayout(statusWire(row), null, "failed");
}

interface OnboardingRequest extends Idem {
  /** Where Stripe sends the owner back after onboarding (our console). */
  returnUrl: string;
  /** Where Stripe sends them when the link expired (the console asks for a fresh one). */
  refreshUrl: string;
  /** ISO country of the academy's business; default: its invoicing entity's country, else AE. */
  country?: string | null;
}

/**
 * `POST /commerce/admin/connect/onboarding` — create the academy's connected account on first use
 * and return a fresh hosted onboarding link (single-use, short-lived).
 */
export const startConnectOnboarding = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/connect/onboarding",
    tags: ["financial"],
    sensitive: true,
  },
  async (
    req: OnboardingRequest,
  ): Promise<{ url: string; expiresAt: string; status: ConnectStatusWire }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      // Row 20.7: a money moment needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      // ACA-3565: where payouts land is an always-asked act ("every time", a passkey or app code).
      // ACA-3978: an API key, a delegated caller (chat write, OAuth app) or a support session is
      // refused, flag or not (a support session is refused first by the impersonation guard: the
      // endpoint is tagged financial; this is defence in depth).
      await requireStepUpFor(a, "payoutBank", stepUpReaders(a.tenantID));
      // A sandbox academy (tenancy/sandbox.ts, row 20.28) connects a Stripe TEST-mode account:
      // `paymentProviderFor` hands it the test client, so no real money and no live account.
      const sandbox = await isSandboxTenant(a.tenantID);
      // Test-mode routing is off here (`stripeSandboxRouting`): a sandbox takes no payments.
      if (sandbox && !sandboxRoutingOn())
        throw coded.failedPrecondition(
          "commerce_sandbox_academy_takes_no_real_payments",
          "A sandbox academy takes no real payments. Connect Stripe from your live academy",
        );
      const returnUrl = checkUrl(req.returnUrl, "returnUrl");
      const refreshUrl = checkUrl(req.refreshUrl, "refreshUrl");
      if (req.country && !isSignupCountry(req.country))
        throw coded.invalidArgument(
          "commerce_country_is_where_academy_operates_ae",
          "country is where the academy operates: AE, SA, BH, KW, OM or QA",
        );
      const country = req.country ?? (await defaultCountry(a));
      // No provider call (and no account row) for a country Stripe Connect is not available in.
      await assertConnectCountry(country);
      if (!sandbox) await assertKybForNewAccount((await read(a, connectRow)) !== null);
      const accountRef = await writeOp(
        userActor(a),
        {
          op: "connectAccount",
          key: `connect-account:${a.tenantID}`,
          request: {},
          actorKey: DERIVED,
        },
        async (tx) => {
          const existing = await connectRow(tx.em);
          if (existing) return existing.account_ref;
          const acct = await (
            await paymentProviderFor(a.tenantID)
          ).createConnectAccount({
            country,
            metadata: { tenant_id: tx.tenantID },
            idempotencyKey: `${tx.tenantID}:connect-account`,
          });
          await tx.em.execute(
            `INSERT INTO connect_accounts (tenant_id, account_ref, country, charges_enabled,
               payouts_enabled, details_submitted, currently_due, created_at, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, false, false,
               false, '{}', now(), now())`,
            [acct.id, country],
          );
          await tx.em.execute(
            `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at)
             VALUES (?, ?, 'connect_account', now()) ON CONFLICT DO NOTHING`,
            [acct.id, fromPublicId("tenant", tx.tenantID)],
          );
          await tx.audit({
            action: "connect.account_created",
            scopePath: await tenantRoot(tx),
            target: { type: "connect_account", id: acct.id, label: mask(acct.id) },
            changes: [{ field: "country", after: country, class: "public" }],
          });
          return acct.id;
        },
      );
      const link = await (
        await paymentProviderFor(a.tenantID)
      ).createAccountLink({ accountRef, refreshUrl, returnUrl });
      return {
        url: link.url,
        expiresAt: new Date(link.expiresAt * 1000).toISOString(),
        status: statusWire(await read(a, connectRow)),
      };
    }),
);

/**
 * One Stripe account serves one academy. Checked before the insert so the owner gets a message they
 * can act on (the unique index on `connect_accounts.account_ref` is the hard guard); the owner of a
 * link is never named. `provider_refs` is global, so another academy's link is visible here.
 */
export async function assertAccountNotLinkedElsewhere(
  accountRef: string,
  tenantID: string,
): Promise<void> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM provider_refs
        WHERE provider_ref = ? AND kind = 'connect_account'`,
      [accountRef],
    ),
  );
  if (rows[0] && rows[0].tenant_id !== fromPublicId("tenant", tenantID))
    throw withCode(
      APIError.failedPrecondition(
        "That Stripe account is already connected to another academy. Use a separate Stripe account for each academy.",
      ).withDetails({ code: "connect_account_already_linked" }),
      "commerce_connect_account_already_linked",
    );
}

/** How long the owner has to finish Stripe's authorise screen. */
const OAUTH_STATE_MINUTES = 15;

/**
 * The one redirect URI registered with Stripe per environment (Stripe allows no wildcards, so an
 * academy's own subdomain or custom domain can't be one). The console Worker forwards it to
 * `connectOAuthReturn`, which sends the browser back to the academy's stored origin + path.
 */
// shortcut: local dev (no console Worker) has no /stripe/connect/return; the fake provider never redirects, so only a real Stripe test client needs it.
export function connectOAuthRedirectUri(consoleUrl = envConfig().consoleUrl): string {
  return `${consoleUrl}/stripe/connect/return`;
}

/**
 * `POST /commerce/admin/connect/oauth-link` — "I already have a Stripe account" (Stripe Connect
 * OAuth, Standard scope): a one-time authorise URL for the academy's existing account. The `state`
 * is bound to this academy; `…/oauth-complete` exchanges the returned code. An academy that is
 * already connected keeps its account (it must be disconnected by Academorix support first).
 */
export const startConnectOAuth = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/connect/oauth-link",
    tags: ["financial"],
    sensitive: true,
  },
  /** `redirectUri`: where to come back to (the academy's own origin + path), kept server side. */
  async (req: { redirectUri: string }): Promise<{ url: string }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      // Row 20.7: a money moment needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      // ACA-3565: where payouts land is an always-asked act ("every time", a passkey or app code).
      // ACA-3978: an API key, a delegated caller (chat write, OAuth app) or a support session is
      // refused, flag or not (a support session is refused first by the impersonation guard: the
      // endpoint is tagged financial; this is defence in depth).
      await requireStepUpFor(a, "payoutBank", stepUpReaders(a.tenantID));
      await assertConnectCountry(await defaultCountry(a));
      const back = new URL(checkUrl(req.redirectUri, "redirectUri"));
      for (const k of OAUTH_RETURN_PARAMS) back.searchParams.delete(k);
      if (await read(a, connectRow))
        throw coded.failedPrecondition(
          "commerce_this_academy_already_has_stripe_account",
          "This academy already has a Stripe account connected. Contact support to switch it.",
        );
      // A sandbox can't link an existing (live) Stripe account: it creates a test-mode one instead.
      if (await isSandboxTenant(a.tenantID))
        throw coded.failedPrecondition(
          "commerce_sandbox_academy_takes_no_real_payments",
          sandboxRoutingOn()
            ? 'A sandbox academy can\'t link an existing Stripe account. Use "Create one for me" to get a test-mode account'
            : "A sandbox academy takes no real payments. Connect Stripe from your live academy",
        );
      // KYB first when required, as for any new account.
      await assertKybForNewAccount(false);
      const clientId = connectClientId();
      // Only the fake provider (local / test) works without Stripe's client id.
      if (!clientId && (await paymentProviderFor(a.tenantID)).name !== "fake")
        throw coded.failedPrecondition(
          "commerce_link_existing_stripe_unavailable",
          'Linking an existing Stripe account isn\'t set up yet. Use "Create one for me" or contact support.',
        );
      const nonce = randomBytes(24).toString("hex");
      await read(a, (em) =>
        em.execute(
          `INSERT INTO connect_oauth_states (nonce, tenant_id, expires_at)
           VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, now() + (? || ' minutes')::interval)`,
          [nonce, String(OAUTH_STATE_MINUTES)],
        ),
      );
      await withGlobal(await getOrm(), async (em) => {
        await em.execute(`DELETE FROM connect_oauth_returns WHERE expires_at < now()`);
        await em.execute(
          `INSERT INTO connect_oauth_returns (nonce, return_url, expires_at)
           VALUES (?, ?, now() + (? || ' minutes')::interval)`,
          [nonce, back.toString(), String(OAUTH_STATE_MINUTES)],
        );
      });
      const u = new URL("https://connect.stripe.com/oauth/authorize");
      u.searchParams.set("response_type", "code");
      u.searchParams.set("client_id", clientId ?? "ca_fake_local");
      u.searchParams.set("scope", "read_write");
      u.searchParams.set("state", nonce);
      u.searchParams.set("redirect_uri", connectOAuthRedirectUri());
      return { url: u.toString() };
    }),
);

/** What Stripe appends to the redirect; passed on to the academy's page, nothing else. */
const OAUTH_RETURN_PARAMS = ["code", "state", "scope", "error", "error_description"] as const;

/**
 * Where the browser goes after Stripe: the stored return URL of a live state, with Stripe's
 * params. Read only — `completeConnectOAuth` still consumes the state under the academy's session.
 * Null for an unknown or expired state.
 */
export async function connectOAuthReturnLocation(query: URLSearchParams): Promise<string | null> {
  const state = query.get("state") ?? "";
  if (!/^[0-9a-f]{48}$/.test(state)) return null;
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ return_url: string }[]>(
      `SELECT return_url FROM connect_oauth_returns WHERE nonce = ? AND expires_at > now()`,
      [state],
    ),
  );
  const target = rows[0]?.return_url;
  if (!target) return null;
  const out = new URL(target);
  for (const k of OAUTH_RETURN_PARAMS) {
    const v = query.get(k);
    if (v !== null) out.searchParams.set(k, v.slice(0, 500));
  }
  return out.toString();
}

/**
 * `GET /commerce/connect/oauth-return` — PUBLIC by necessity: the console Worker forwards Stripe's
 * fixed redirect (`<console>/stripe/connect/return`) here, and this 302s to the academy's own page.
 */
export const connectOAuthReturn = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/commerce/connect/oauth-return",
    sensitive: true,
  },
  async (req: IncomingMessage, resp: ServerResponse) => {
    let location: string | null = null;
    try {
      location = await connectOAuthReturnLocation(
        new URL(req.url ?? "/", "http://return.local").searchParams,
      );
    } catch {
      location = null;
    }
    resp.setHeader("cache-control", "no-store");
    resp.setHeader("referrer-policy", "no-referrer");
    if (location) {
      resp.statusCode = 302;
      resp.setHeader("location", location);
      resp.end();
    } else {
      resp.statusCode = 400;
      resp.setHeader("content-type", "text/plain; charset=utf-8");
      resp.end("This Stripe connection has expired. Start again from Academorix.");
    }
  },
);

/**
 * `POST /commerce/admin/connect/oauth-complete` — the console hands back the `code` + `state` from
 * Stripe's redirect. The state must be this academy's, unused and fresh; the code is exchanged for
 * the existing `acct_…`, which is stored exactly like a created account (same webhooks, direct
 * charges and application fee). Anything else answers `not_found`.
 */
export const completeConnectOAuth = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/connect/oauth-complete",
    tags: ["financial"],
    sensitive: true,
  },
  async (req: Idem & { code: string; state: string }): Promise<ConnectStatusWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      // Row 20.7: a money moment needs a passkey or two-step verification on the account.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      const used = await read(a, (em) =>
        em.execute<{ nonce: string }[]>(
          `DELETE FROM connect_oauth_states
            WHERE nonce = ? AND expires_at > now()
              AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          RETURNING nonce`,
          [req.state],
        ),
      );
      if (!used.length)
        throw coded.notFound(
          "commerce_that_stripe_connection_has_expired_start_again",
          "That Stripe connection has expired. Start again.",
        );
      await withGlobal(await getOrm(), (em) =>
        em.execute(`DELETE FROM connect_oauth_returns WHERE nonce = ?`, [req.state]),
      );
      const country = await defaultCountry(a);
      const acct = await (await paymentProviderFor(a.tenantID)).exchangeOAuthCode(req.code);
      const fresh = await (await paymentProviderFor(a.tenantID)).retrieveAccount(acct.id);
      await writeOp(
        userActor(a),
        {
          op: "connectAccountLink",
          key: `connect-link:${a.tenantID}:${acct.id}`,
          request: {},
          actorKey: DERIVED,
        },
        async (tx) => {
          if (await connectRow(tx.em))
            throw coded.failedPrecondition(
              "commerce_this_academy_already_has_stripe_account_2",
              "This academy already has a Stripe account connected.",
            );
          await assertAccountNotLinkedElsewhere(acct.id, tx.tenantID);
          await tx.em.execute(
            `INSERT INTO connect_accounts (tenant_id, account_ref, country, charges_enabled,
               payouts_enabled, details_submitted, currently_due, created_at, updated_at)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?::text[], now(), now())`,
            [
              acct.id,
              country,
              fresh.chargesEnabled,
              fresh.payoutsEnabled,
              fresh.detailsSubmitted,
              pgArrayLiteral(fresh.currentlyDue),
            ],
          );
          await tx.em.execute(
            `INSERT INTO provider_refs (provider_ref, tenant_id, kind, created_at)
             VALUES (?, ?, 'connect_account', now()) ON CONFLICT DO NOTHING`,
            [acct.id, fromPublicId("tenant", tx.tenantID)],
          );
          await tx.audit({
            action: "connect.account_linked",
            scopePath: await tenantRoot(tx),
            target: { type: "connect_account", id: acct.id, label: mask(acct.id) },
            changes: [{ field: "source", after: "oauth", class: "public" }],
          });
        },
      );
      return statusWire(await read(a, connectRow));
    }),
);

export interface ConnectPayoutWire {
  id: string;
  amount: { amountMinor: number; currency: string };
  status: string;
  arrivalDate: string;
  createdAt: string;
  /** Why a failed payout failed: Stripe's code as a fixed union; null when it did not fail. */
  failureCode: PayoutFailureCode | null;
  /**
   * The payout bank for this payout's own currency (last 4, bank name; CN-17), read with the
   * list for this response only. Null when Stripe holds no bank in that currency or the bank
   * read failed (`status.payoutRead` tells which).
   */
  bank: { last4: string; bankName: string | null } | null;
  /**
   * The bank's own reference for this payout (Stripe's trace id; M5, R1-35), only where the bank
   * returned one; null while it is pending or where the bank gives none.
   */
  bankReference: string | null;
}

/**
 * The connected account's recent payouts (from Stripe) and its status, for a caller with
 * `finance.manage` and an enrolled second factor (row 20.7: a money moment).
 */
async function recentPayouts(
  a: ReturnType<typeof me>,
  permission: "finance.manage" | "reports.export",
): Promise<{ payouts: ConnectPayoutWire[]; status: ConnectStatusWire }> {
  staff(a, "finance.manage");
  if (permission !== "finance.manage") staff(a, permission);
  // Row 20.7: a money moment needs a passkey or two-step verification on the account.
  await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
  const row = await read(a, connectRow);
  if (!row) return { payouts: [], status: statusWire(null) };
  const provider = await paymentProviderFor(a.tenantID);
  // Backlog E8: a refused read answers `unavailable`, which is never logged, so the cause
  // stayed invisible on staging. Log Stripe's error code (no account ref, no amounts).
  const list = await provider.listPayouts(row.account_ref, 50).catch((e: unknown) => {
    warn("commerce: payouts read failed", {
      code: e instanceof APIError ? e.code : "error",
      reason: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
    throw e;
  });
  // The bank and schedule are a second, best-effort read: the list still answers without them.
  const details = await readPayoutDetails(provider, row.account_ref);
  return {
    payouts: list.map((p) => ({
      id: p.id,
      amount: { amountMinor: p.amountMinor, currency: p.currency },
      status: p.status,
      arrivalDate: p.arrivalDate,
      createdAt: p.createdAt,
      failureCode: p.failureCode ?? null,
      bank: payoutBankFor(details, p.currency),
      bankReference: p.bankReference ?? null,
    })),
    status: withPayout(statusWire(row), details, details ? "read" : "failed"),
  };
}

/** `GET /commerce/admin/connect/payouts` — the connected account's recent payouts (from Stripe). */
export const connectPayouts = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/connect/payouts",
    tags: ["financial"],
  },
  async (): Promise<{ payouts: ConnectPayoutWire[]; status: ConnectStatusWire }> =>
    guard(async () => recentPayouts(me(), "finance.manage")),
);

export interface ConnectPayoutsCsvWire {
  filename: string;
  csv: string;
  /** Data rows, header excluded. */
  rows: number;
}

/**
 * `GET /commerce/admin/connect/payouts/csv` — the recent payouts as a CSV file (spec 058 E.41).
 * `finance.manage` and an enrolled second factor to read them, `reports.export` to take them away,
 * audited as `report.exported` with the row count only (never a row).
 */
export const connectPayoutsCsv = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/connect/payouts/csv",
    tags: ["financial"],
  },
  async (): Promise<ConnectPayoutsCsvWire> =>
    guard(async () => {
      const a = me();
      const { payouts } = await recentPayouts(a, "reports.export");
      const out = payoutsCsv(payouts, new Date().toISOString().slice(0, 10));
      await recordAudit(a, a.tenantID, {
        action: "report.exported",
        scopePath: a.grantedPaths[0] ?? "",
        target: { type: "report", id: "connect-payouts", label: out.filename },
        changes: [{ field: "rows", after: out.rows, class: "internal" }],
      });
      return out;
    }),
);

/** One money movement inside a payout (M4, R1-35), matched to its invoice where we hold one. */
export interface PayoutPaymentWire {
  /** Stripe's balance transaction id. */
  id: string;
  kind: PayoutTransactionKind;
  /** Signed, minor units: a payment positive, a refund or dispute negative. */
  gross: { amountMinor: number; currency: string };
  /** Stripe's fees on it, minor units (positive: taken from the academy). */
  fee: { amountMinor: number; currency: string };
  /** What the payout carried for it: gross − fee. */
  net: { amountMinor: number; currency: string };
  createdAt: string;
  /**
   * The invoice this payment or refund was for, when it was paid in Academorix and the caller's
   * grants reach it; null otherwise (a payment taken in the Stripe Dashboard, a fee line).
   */
  invoice: { id: string; number: string } | null;
}

/** How many movements one read answers; a longer payout says `hasMore`. */
export const PAYOUT_PAYMENTS_LIMIT = 100;

/** The per-kind count and the net total of a payout's movements (integer minor units). */
export function payoutPaymentsSummary(rows: readonly PayoutPaymentWire[]): {
  count: number;
  paymentCount: number;
  netMinor: number;
} {
  let netMinor = 0;
  let paymentCount = 0;
  for (const r of rows) {
    netMinor += r.net.amountMinor;
    if (r.kind === "payment") paymentCount += 1;
  }
  return { count: rows.length, paymentCount, netMinor };
}

/** Stripe's movements + the PaymentIntent → invoice map → the wire rows. */
export function payoutPaymentsWire(
  txs: readonly PayoutTransaction[],
  invoices: ReadonlyMap<string, { id: string; number: string }>,
): PayoutPaymentWire[] {
  return txs.map((t) => ({
    id: t.id,
    kind: t.kind,
    gross: { amountMinor: t.grossMinor, currency: t.currency },
    fee: { amountMinor: t.feeMinor, currency: t.currency },
    net: { amountMinor: t.netMinor, currency: t.currency },
    createdAt: t.createdAt,
    invoice: (t.paymentIntentRef && invoices.get(t.paymentIntentRef)) || null,
  }));
}

/**
 * `GET /commerce/admin/connect/payouts/:payoutId/payments` — the payments, refunds, disputes and
 * fees one payout carried (M4, R1-35), read from Stripe per request (a second call per payout,
 * so only when a payout is opened) and matched to invoices through our PaymentIntents. Never
 * stored or cached; amounts and ids only, no payer name or card detail.
 */
export const connectPayoutPayments = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/connect/payouts/:payoutId/payments",
    tags: ["financial"],
  },
  async ({
    payoutId,
  }: {
    payoutId: string;
  }): Promise<{
    payments: PayoutPaymentWire[];
    count: number;
    paymentCount: number;
    netMinor: number;
    /** True when the payout carried more than this read answers. */
    hasMore: boolean;
  }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      // A malformed id is answered like an unknown one: nothing reaches Stripe.
      if (!PAYOUT_REF.test(payoutId))
        throw coded.notFound("commerce_payout_not_found", "Payout not found");
      const row = await read(a, connectRow);
      if (!row) throw coded.notFound("commerce_payout_not_found", "Payout not found");
      const provider = await paymentProviderFor(a.tenantID);
      const r = await provider
        .listPayoutTransactions(row.account_ref, payoutId, PAYOUT_PAYMENTS_LIMIT)
        .catch((e: unknown) => {
          warn("commerce: payout payments read failed", {
            code: e instanceof APIError ? e.code : "error",
          });
          throw e;
        });
      const refs = [
        ...new Set(r.transactions.map((t) => t.paymentIntentRef).filter((x): x is string => !!x)),
      ];
      const invoices = new Map<string, { id: string; number: string }>();
      // An empty payout (fees only, or no PaymentIntent named) skips the read. The refs go in as ONE
      // array literal: a JS array is spread by the driver into `?, ?, …` and the query fails (ACA-683).
      if (refs.length > 0) {
        const found = await readScoped(a, (em) =>
          em.execute<{ provider_ref: string; id: string; number: string }[]>(
            `SELECT pi.provider_ref, i.id, i.number
               FROM payment_intents pi
               JOIN invoices i ON i.id = pi.invoice_id AND i.tenant_id = pi.tenant_id
              WHERE pi.provider_ref = ANY(?::text[])`,
            [pgArrayLiteral(refs)],
          ),
        );
        for (const f of found)
          invoices.set(f.provider_ref, { id: toPublicId("invoice", f.id), number: f.number });
      }
      const payments = payoutPaymentsWire(r.transactions, invoices);
      return { payments, ...payoutPaymentsSummary(payments), hasMore: r.hasMore };
    }),
);

/** The payout bank and schedule from Stripe, or null when it can't be read. Logs the code only. */
async function readPayoutDetails(
  provider: { retrieveAccount(ref: string): Promise<ConnectAccountState> },
  accountRef: string,
): Promise<PayoutDetails | null> {
  try {
    return (await provider.retrieveAccount(accountRef)).payout ?? null;
  } catch (e) {
    warn("commerce: payout details read failed", {
      code: e instanceof APIError ? e.code : "error",
    });
    return null;
  }
}

export interface MerchantBalanceWire {
  currency: string;
  /**
   * The academy's Stripe balance as the ledger knows it (`cash`, net): collected − Academorix's
   * fee − Stripe's fee − refunds − payouts.
   */
  balanceMinor: number;
  /** Card payments collected (gross). */
  collectedMinor: number;
  /** Academorix Pay application fees (net of fees refunded with card refunds). */
  feesMinor: number;
  /** Stripe's processing fees, from each charge's balance transaction (the academy pays them). */
  stripeFeesMinor: number;
  /** Refunded to cards. */
  refundedMinor: number;
  /** Paid out to the academy's bank (net of failed payouts). */
  paidOutMinor: number;
  /** When the daily Stripe ↔ ledger reconciliation last ran for this currency (null: never). */
  lastReconciledAt: string | null;
  /** Stripe's balance minus the ledger's at that run (0 = reconciled; null: never ran). */
  driftMinor: number | null;
  /** The connected account's Stripe balance that can be paid out now (null: Stripe not read). */
  availableMinor: number | null;
  /** Stripe's pending balance: card money not yet available to pay out. Money in a payout already in transit is in neither figure (null: Stripe not read). */
  onTheWayMinor: number | null;
  /** Open card disputes (needs response or under review), summed; from our own records. */
  heldMinor: number;
  /** The earliest payout not yet paid (pending or in transit); null: none, or Stripe not read. */
  nextPayout: { amountMinor: number; arrivalDate: string; status: string } | null;
  /** The current month (UTC) from the ledger. */
  statement: PeriodStatement;
}

export interface PeriodStatement {
  /** First day of the month (UTC), `YYYY-MM-DD`. */
  periodStart: string;
  /** First day of the next month (UTC), `YYYY-MM-DD`; the period is `[start, end)`. */
  periodEnd: string;
  /** The ledger balance carried over from before the month. */
  openingMinor: number;
  collectedMinor: number;
  /** Academorix Pay fees. */
  feesMinor: number;
  /** Stripe's processing fees. */
  stripeFeesMinor: number;
  refundedMinor: number;
  /** Disputes open now (as `heldMinor`). */
  heldMinor: number;
  paidOutMinor: number;
  /** Everything else that moved the balance (dispute funds, reversals, adjustments). */
  otherMinor: number;
  /** The ledger balance at the end of the period so far: opening + collected − fees − … + other. */
  closingMinor: number;
}

/** `ok`; `unavailable` when a Stripe read failed (Stripe figures null); `not_connected`. */
export type StripeReadState = "ok" | "unavailable" | "not_connected";

/** A ledger sum for the statement: one currency, transaction kind, account, and side of the month start. */
export interface StatementRow {
  currency: string;
  kind: string;
  account: string;
  /** `before` the period start, or `in` the period. */
  bucket: "before" | "in";
  s: string;
}

const DAY = (d: Date) => d.toISOString().slice(0, 10);

/** The UTC month containing `now`: `[start, end)`. */
export function monthBoundsUtc(now: Date): { start: Date; end: Date } {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

/** The instant a calendar day starts (00:00) in `timeZone` (DST-safe: the offset is read at that instant). */
function startOfDayIn(year: number, month0: number, timeZone: string): Date {
  const guess = Date.UTC(year, month0, 1);
  const offsetAt = (at: number): number => {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(at));
    const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
    return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - at;
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first));
}

/**
 * The statement month containing `now` in the ACADEMY's time zone: `[start, end)` are the instants of local
 * midnight on the 1st and on the 1st of the next month, and `startDay` / `endDay` the local dates for the
 * statement's labels. A payment at 01:00 on the 1st (local) belongs to the new month, not the previous one.
 */
export function monthBoundsIn(
  now: Date,
  timeZone: string,
): { start: Date; end: Date; startDay: string; endDay: string } {
  const [y, m] = localDateIn(now, timeZone).split("-").map(Number) as [number, number];
  const next = m === 12 ? { y: y + 1, m0: 0 } : { y, m0: m };
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    start: startOfDayIn(y, m - 1, timeZone),
    end: startOfDayIn(next.y, next.m0, timeZone),
    startDay: `${y}-${pad(m)}-01`,
    endDay: `${next.y}-${pad(next.m0 + 1)}-01`,
  };
}

/** Per-currency period statements from the ledger sums (minor units; integers only). */
export function statementsFrom(
  rows: readonly StatementRow[],
  heldByCurrency: ReadonlyMap<string, number>,
  bounds: { start: Date; end: Date; startDay?: string; endDay?: string },
): Map<string, PeriodStatement> {
  const out = new Map<string, PeriodStatement>();
  const blank = (currency: string): PeriodStatement => ({
    periodStart: bounds.startDay ?? DAY(bounds.start),
    periodEnd: bounds.endDay ?? DAY(bounds.end),
    openingMinor: 0,
    collectedMinor: 0,
    feesMinor: 0,
    stripeFeesMinor: 0,
    refundedMinor: 0,
    heldMinor: heldByCurrency.get(currency) ?? 0,
    paidOutMinor: 0,
    otherMinor: 0,
    closingMinor: 0,
  });
  for (const r of rows) {
    const st = out.get(r.currency) ?? blank(r.currency);
    out.set(r.currency, st);
    const n = Number(r.s);
    if (r.bucket === "before") {
      if (r.account === "cash") st.openingMinor += n;
      continue;
    }
    if (r.account === "platform_fees") st.feesMinor += n;
    else if (r.account === "processing_fees") st.stripeFeesMinor += n;
    else if (r.account === "cash") {
      if (r.kind === "card_payment") st.collectedMinor += n;
      else if (r.kind === "refund_to_card") st.refundedMinor -= n;
      else if (r.kind === "payout" || r.kind === "payout_reversed") st.paidOutMinor -= n;
      else if (r.kind !== "platform_fee" && r.kind !== "processing_fee") st.otherMinor += n;
    }
  }
  for (const currency of heldByCurrency.keys())
    if (!out.has(currency)) out.set(currency, blank(currency));
  for (const st of out.values())
    st.closingMinor =
      st.openingMinor +
      st.collectedMinor -
      st.feesMinor -
      st.stripeFeesMinor -
      st.refundedMinor -
      st.paidOutMinor +
      st.otherMinor;
  return out;
}

/** The cumulative ledger figures of one currency (the wallet's headline numbers). */
export interface LedgerTotals {
  balanceMinor: number;
  collectedMinor: number;
  feesMinor: number;
  stripeFeesMinor: number;
  refundedMinor: number;
  paidOutMinor: number;
}

/**
 * The cumulative ledger figures per currency, from the SAME rows the statement is built from (both
 * buckets: before the month and in it). One set of sums feeds the balance and the statement, so the
 * balance always equals the statement's closing: they were two reads before (CN-14), and a payment
 * posted between them showed two different numbers.
 */
export function totalsFrom(rows: readonly StatementRow[]): Map<string, LedgerTotals> {
  const out = new Map<string, LedgerTotals>();
  for (const r of rows) {
    const t = out.get(r.currency) ?? {
      balanceMinor: 0,
      collectedMinor: 0,
      feesMinor: 0,
      stripeFeesMinor: 0,
      refundedMinor: 0,
      paidOutMinor: 0,
    };
    out.set(r.currency, t);
    const n = Number(r.s);
    if (r.account === "platform_fees") t.feesMinor += n;
    else if (r.account === "processing_fees") t.stripeFeesMinor += n;
    else {
      t.balanceMinor += n;
      if (r.kind === "card_payment") t.collectedMinor += n;
      else if (r.kind === "refund_to_card") t.refundedMinor -= n;
      else if (r.kind === "payout" || r.kind === "payout_reversed") t.paidOutMinor -= n;
    }
  }
  return out;
}

/** The earliest payout in `currency` that has not been paid (pending or in transit), or null. */
export function nextPayoutOf(
  payouts: readonly ConnectPayout[],
  currency: string,
): MerchantBalanceWire["nextPayout"] {
  const open = payouts
    .filter((p) => p.currency === currency && (p.status === "pending" || p.status === "in_transit"))
    .sort((x, y) => x.arrivalDate.localeCompare(y.arrivalDate));
  const p = open[0];
  return p ? { amountMinor: p.amountMinor, arrivalDate: p.arrivalDate, status: p.status } : null;
}

/**
 * `GET /commerce/admin/connect/balance` — the merchant wallet (D6): derived from the ledger per
 * currency, never a stored balance, plus Stripe's available / on-the-way figures, the open
 * disputes held, the next payout and this month's statement. `finance.manage`. A Stripe read
 * that fails answers the ledger figures with the Stripe ones null and `stripe: "unavailable"`.
 */
export const connectBalance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/connect/balance",
    tags: ["financial"],
  },
  async (): Promise<{
    balances: MerchantBalanceWire[];
    feeBps: number;
    stripe: StripeReadState;
  }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      // The statement month is the academy's own (its business country's time zone), not UTC.
      const bounds = monthBoundsIn(new Date(), timezoneForCountry(await defaultCountry(a)));
      // ONE ledger read: the balance and the statement are both built from these rows (CN-14).
      const { period, held } = await read(a, async (em) => ({
        period: await em.execute<StatementRow[]>(
          `SELECT e.currency, t.kind, e.account,
                  CASE WHEN t.at < ? THEN 'before' ELSE 'in' END AS bucket,
                  SUM(e.amount_minor)::text AS s
             FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.txn_id
            WHERE e.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND e.account IN ('cash', 'platform_fees', 'processing_fees')
              AND t.at < ?
            GROUP BY e.currency, t.kind, e.account, bucket`,
          [bounds.start, bounds.end],
        ),
        held: await em.execute<{ currency: string; s: string }[]>(
          `SELECT currency, SUM(amount_minor)::text AS s FROM disputes
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND status IN ('needs_response', 'under_review')
            GROUP BY currency`,
        ),
      }));
      const heldBy = new Map(held.map((h) => [h.currency, Number(h.s)]));
      const statements = statementsFrom(period, heldBy, bounds);

      const by = new Map<string, MerchantBalanceWire>();
      const entry = (currency: string): MerchantBalanceWire => {
        const b = by.get(currency) ?? {
          currency,
          balanceMinor: 0,
          collectedMinor: 0,
          feesMinor: 0,
          stripeFeesMinor: 0,
          refundedMinor: 0,
          paidOutMinor: 0,
          lastReconciledAt: null,
          driftMinor: null,
          availableMinor: null,
          onTheWayMinor: null,
          heldMinor: heldBy.get(currency) ?? 0,
          nextPayout: null,
          statement:
            statements.get(currency) ??
            statementsFrom([], new Map([[currency, 0]]), bounds).get(currency)!,
        };
        by.set(currency, b);
        return b;
      };
      for (const [currency, t] of totalsFrom(period)) Object.assign(entry(currency), t);
      for (const currency of heldBy.keys()) entry(currency);
      for (const [currency, run] of await read(a, latestReconciliation)) {
        const b = by.get(currency);
        if (b) {
          b.lastReconciledAt = run.at;
          b.driftMinor = run.driftMinor;
        }
      }

      // Stripe's own figures: read per request, never stored. A failure keeps the ledger figures.
      let stripe: StripeReadState = "not_connected";
      const row = await read(a, connectRow);
      if (row) {
        try {
          const provider = await paymentProviderFor(a.tenantID);
          const [lines, payouts] = await Promise.all([
            provider.retrieveBalance(row.account_ref),
            provider.listPayouts(row.account_ref, 50),
          ]);
          for (const l of lines) {
            const b = entry(l.currency);
            b.availableMinor = l.availableMinor;
            b.onTheWayMinor = l.pendingMinor;
          }
          for (const b of by.values()) b.nextPayout = nextPayoutOf(payouts, b.currency);
          stripe = "ok";
        } catch (e) {
          // The code only: no account ref, no amounts.
          warn("commerce: connect balance read failed", {
            code: e instanceof APIError ? e.code : "error",
          });
          stripe = "unavailable";
        }
      }
      return { balances: [...by.values()], feeBps: await payFeeBps(a.tenantID), stripe };
    }),
);

/** The latest reconciliation per currency, for the merchant wallet (`GET …/connect/balance`). */
async function latestReconciliation(
  em: EntityManager,
): Promise<Map<string, { at: string; driftMinor: number }>> {
  const rows = await em.execute<{ currency: string; at: Date | string; drift: string }[]>(
    `SELECT DISTINCT ON (currency) currency, created_at AS at, drift_minor::text AS drift
       FROM reconciliation_runs
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
      ORDER BY currency, created_at DESC`,
  );
  return new Map(
    rows.map((r) => [
      r.currency,
      { at: new Date(r.at).toISOString(), driftMinor: Number(r.drift) },
    ]),
  );
}
