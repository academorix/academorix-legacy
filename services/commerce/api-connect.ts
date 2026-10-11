import { isSignupCountry } from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../lib/errors";
import { resolveIssuer } from "./issuer";
import { tenantRoot, userActor, writeOp } from "./op";
import { me, read, staff } from "./shared";
import { paymentProvider, type ConnectAccountState } from "./stripe";

/*
 * Stripe Connect onboarding — the skeleton (BE-1, Day 2 of the pilot plan). Each academy gets
 * one Express connected account; the owner / finance finishes onboarding on Stripe's hosted page
 * (an Account Link), and the account's flags come back through `GET …/connect` (refreshed from
 * Stripe) and the signed `account.updated` webhook (webhook.ts). Payouts are read from Stripe.
 *
 * Nothing charges through the connected account yet: until Connect is approved the pilot runs
 * on the platform's test mode, or pay-by-transfer / cash (owner decision 2026-09-30). The next
 * step is destination charges with `application_fee_amount` on `createPaymentIntent`.
 *
 * `finance.manage`. Ids and flags only: no bank details, no identity documents reach us.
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
  updatedAt: string | null;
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
      updatedAt: null,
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
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

/** Store the flags of an Account object (status refresh or the verified webhook). */
export async function saveAccountState(em: EntityManager, s: ConnectAccountState): Promise<void> {
  await em.execute(
    `UPDATE connect_accounts
        SET charges_enabled = ?, payouts_enabled = ?, details_submitted = ?,
            currently_due = ?::text[], updated_at = now()
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND account_ref = ?`,
    [
      s.chargesEnabled,
      s.payoutsEnabled,
      s.detailsSubmitted,
      `{${s.currentlyDue.map((k) => `"${k.replace(/["\\]/g, "")}"`).join(",")}}`,
      s.id,
    ],
  );
}

/** Only our own app origins (https, or http on localhost for `encore run`) — never an open redirect. */
function checkUrl(u: string, field: string): string {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw APIError.invalidArgument(`${field} must be an absolute URL`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw APIError.invalidArgument(`${field} must be https`);
  return url.toString();
}

/** `GET /commerce/admin/connect` — the academy's Connect status, refreshed from Stripe when connected. */
export const connectStatus = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/connect" },
  async (): Promise<ConnectStatusWire> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const row = await read(a, connectRow);
      if (!row) return statusWire(null);
      try {
        const fresh = await paymentProvider().retrieveAccount(row.account_ref);
        // The fake provider knows nothing a webhook set; keep what is stored then.
        if (paymentProvider().name === "stripe")
          return statusWire(
            await read(a, async (em) => {
              await saveAccountState(em, fresh);
              return connectRow(em);
            }),
          );
      } catch {
        // Stripe unreachable: show what we last knew.
      }
      return statusWire(row);
    }),
);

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
  },
  async (
    req: OnboardingRequest,
  ): Promise<{ url: string; expiresAt: string; status: ConnectStatusWire }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const returnUrl = checkUrl(req.returnUrl, "returnUrl");
      const refreshUrl = checkUrl(req.refreshUrl, "refreshUrl");
      if (req.country && !isSignupCountry(req.country))
        throw APIError.invalidArgument(
          "country is where the academy operates: AE, SA, BH, KW, OM or QA",
        );
      let country = req.country ?? null;
      if (!country) {
        const root = a.grantedPaths[0]?.split(".")[0];
        const issuer = root
          ? await resolveIssuer(userActor(a), { path: root }, "AED").catch(() => null)
          : null;
        country = issuer?.entity?.country ?? "AE";
      }
      const accountRef = await writeOp(
        userActor(a),
        { op: "connectAccount", key: `connect-account:${a.tenantID}`, request: {} },
        async (tx) => {
          const existing = await connectRow(tx.em);
          if (existing) return existing.account_ref;
          const acct = await paymentProvider().createConnectAccount({
            country: country!,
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
      const link = await paymentProvider().createAccountLink({ accountRef, refreshUrl, returnUrl });
      return {
        url: link.url,
        expiresAt: new Date(link.expiresAt * 1000).toISOString(),
        status: statusWire(await read(a, connectRow)),
      };
    }),
);

export interface ConnectPayoutWire {
  id: string;
  amount: { amountMinor: number; currency: string };
  status: string;
  arrivalDate: string;
  createdAt: string;
}

/** `GET /commerce/admin/connect/payouts` — the connected account's recent payouts (from Stripe). */
export const connectPayouts = api(
  { expose: true, auth: true, method: "GET", path: "/commerce/admin/connect/payouts" },
  async (): Promise<{ payouts: ConnectPayoutWire[]; status: ConnectStatusWire }> =>
    guard(async () => {
      const a = me();
      staff(a, "finance.manage");
      const row = await read(a, connectRow);
      if (!row) return { payouts: [], status: statusWire(null) };
      const list = await paymentProvider().listPayouts(row.account_ref, 50);
      return {
        payouts: list.map((p) => ({
          id: p.id,
          amount: { amountMinor: p.amountMinor, currency: p.currency },
          status: p.status,
          arrivalDate: p.arrivalDate,
          createdAt: p.createdAt,
        })),
        status: statusWire(row),
      };
    }),
);
