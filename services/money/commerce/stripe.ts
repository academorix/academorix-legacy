import { createHash } from "node:crypto";
import { coded } from "../../lib/errors";

import { providerAmountProblem } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { tenancy } from "~encore/clients";
import { envConfig } from "../../lib/env-config";
import { assertFakesAllowed, fakeProviders, PREVIEW_SIGNING } from "../../lib/provider-mode";
import {
  assertResponseLivemode,
  checkStripeKey,
  isProductionEnv,
  stripeKeyKind,
} from "../../lib/stripe-mode";
import { readAppSecret } from "../../lib/secrets";
import { figentraPayProvider } from "./figentra-pay";
import { adapterFor } from "./payment-processor";
import { paymentProcessor } from "./processor-switch";

/*
 * Stripe, without the SDK: PaymentIntents and refunds over the REST API, and webhook signature
 * verification (Stripe-Signature `t=…,v1=…`, HMAC-SHA256 over `${t}.${rawBody}`, 5-minute
 * tolerance, constant-time compare).
 *
 * Secrets (names only — a human sets each value per environment):
 *   StripeSecretKey      the API key; outside production only a TEST key (sk_test_ / rk_test_) is accepted
 *   StripeWebhookSecret  the endpoint's signing secret (whsec_…)
 *   StripeConnectWebhookSecret  the Connect endpoint's signing secret (whsec_…, events on
 *                        connected accounts: `account.updated`, payouts, and — with direct
 *                        charges — the academy's PaymentIntents, SetupIntents, refunds, disputes)
 *
 * Sandbox academies (tenancy/sandbox.ts, row 20.28) run against Stripe TEST mode in every
 * environment, production included, with their own secrets (names only):
 *   StripeTestSecretKey            a TEST key (sk_test_ / rk_test_); a live key is refused
 *   StripeTestWebhookSecret        the test-mode platform endpoint's signing secret
 *   StripeTestConnectWebhookSecret the test-mode Connect endpoint's signing secret
 * `paymentProviderFor(tenantId)` picks the test client when the academy is a sandbox; a sandbox
 * never reaches the live key and a live academy never reaches the test one.
 *
 * Academorix Pay uses DIRECT charges (ADR 0006): every object of an academy's card payment
 * (Customer, SetupIntent, PaymentIntent, Refund) is created ON its connected account with the
 * `Stripe-Account` header; Academorix takes `application_fee_amount`, Stripe takes its processing
 * fee from the academy (`controller.fees.payer = account`).
 * With no StripeSecretKey in local / test, a fake provider answers (deterministic pi_fake_… ids)
 * so `encore run` and `encore test` need no key; elsewhere card payments are refused.
 */

const stripeSecretKey = secret("StripeSecretKey");
const stripeWebhookSecret = secret("StripeWebhookSecret");
/** The Connect endpoint's signing secret (events on connected accounts arrive on their own endpoint). */
const stripeConnectWebhookSecret = secret("StripeConnectWebhookSecret");
/** The platform's Connect `client_id` (`ca_…`, Stripe → Connect settings) for "I already have a Stripe account". */
const stripeConnectClientId = secret("StripeConnectClientId");
/** Sandbox academies: Stripe TEST mode (row 20.28). */
const stripeTestSecretKey = secret("StripeTestSecretKey");
const stripeTestWebhookSecret = secret("StripeTestWebhookSecret");
const stripeTestConnectWebhookSecret = secret("StripeTestConnectWebhookSecret");

const env = () => appMeta().environment;
const isLocal = () => env().cloud === "local" || env().type === "test";
/** Production by the repo's own definition (lib/stripe-mode.ts), not Encore's environment type alone. */
const isProduction = () => isProductionEnv(env());

export interface CreatedIntent {
  id: string;
  clientSecret: string | null;
  status: string;
}

export interface PaymentProvider {
  readonly name: "stripe" | "fake";
  createPaymentIntent(p: {
    amountMinor: number;
    currency: string;
    paymentMethodRef: string | null;
    /** The payer's Stripe Customer (`cus_…`, on the same account): needed to charge a saved card off-session. */
    customerRef?: string | null;
    /**
     * Academorix Pay: a direct charge ON the academy's connected account (`Stripe-Account`) with
     * Academorix's `application_fee_amount`. Null: the platform account (non-production only).
     */
    onAccount?: ChargeAccount | null;
    metadata: Record<string, string>;
    idempotencyKey: string;
    /**
     * A saved card charged with nobody present (the dunning run). Default false: the payer is in
     * the app, the charge is on-session and may answer `requires_action` (3-D Secure).
     */
    offSession?: boolean;
    /**
     * A card-present payment at the desk (ACA-2792 wave h5): `payment_method_types[]=card_present`,
     * captured automatically. The staff app's Stripe Terminal SDK retrieves it with the client secret,
     * collects the card on the reader (or Tap to Pay) and confirms it; the card never reaches us.
     */
    cardPresent?: boolean;
  }): Promise<CreatedIntent>;
  /** A Stripe Customer for a payer on `accountRef` (null: platform); ids + metadata only. */
  createCustomer(p: {
    accountRef: string | null;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
  /**
   * A SetupIntent the device's card sheet confirms to save a card for later (off-session) use.
   * The card number never reaches us; the sheet talks to Stripe with the client secret.
   */
  createSetupIntent(p: {
    accountRef: string | null;
    customerRef: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<CreatedIntent>;
  refund(p: {
    paymentIntentRef: string;
    amountMinor: number;
    /**
     * A direct charge is refunded ON the connected account it was made on, with
     * `refund_application_fee` (all of the fee on a full refund, a proportional part on a partial).
     */
    accountRef: string | null;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{
    id: string;
    status: string;
    /**
     * The refund's balance transaction: settlement currency and Stripe's charge → settlement rate
     * (null rate: no conversion). Absent when Stripe has none yet — the refund then uses the ECB.
     */
    settlement?: { currency: string; exchangeRate: number | null } | null;
  }>;
  /**
   * A refund made outside the app (the academy's Stripe Dashboard, reported by webhook): its
   * balance transaction's settlement currency and rate. Null while Stripe has none (pending).
   */
  refundSettlement(p: {
    refundRef: string;
    accountRef: string | null;
  }): Promise<{ currency: string; exchangeRate: number | null } | null>;
  /** Card display details of a saved PaymentMethod (brand, last 4, expiry — never the number). */
  retrievePaymentMethod(ref: string, accountRef: string | null): Promise<CardDetails>;
  /**
   * Account erasure: detaches a saved card (`pm_…`) from its Customer on the account it was saved
   * on (null: platform). `gone` when the provider has no such card or it is attached to no
   * Customer any more: that is done too. Any other provider trouble throws.
   */
  detachPaymentMethod(p: {
    paymentMethodRef: string;
    accountRef: string | null;
    idempotencyKey: string;
  }): Promise<{ outcome: "detached" | "gone" }>;
  /**
   * Account erasure: deletes a payer's Customer (`cus_…`) on the account it lives on (null:
   * platform). The provider keeps its own charge history. `gone` when there is no such Customer
   * (already deleted): that is done too. Any other provider trouble throws.
   */
  deleteCustomer(p: {
    customerRef: string;
    accountRef: string | null;
  }): Promise<{ outcome: "deleted" | "gone" }>;
  /**
   * Stripe's own processing fee on a succeeded direct charge, from its balance transaction
   * (`fee_details` other than the application fee); null when Stripe has none to show yet.
   * `currency` is the settlement currency; `exchangeRate` is Stripe's charge → settlement rate
   * (null when no conversion happened) — the card side of FX decision D-2.
   */
  processingFee(p: {
    accountRef: string;
    paymentIntentRef: string;
    amountMinor: number;
    currency: string;
  }): Promise<{ feeMinor: number; currency: string; exchangeRate: number | null } | null>;

  // --- Connect (the academy's own Stripe account; test mode until the platform is approved) ---
  /**
   * The academy's connected account (metadata: our tenant id): the academy pays Stripe's fees,
   * Stripe carries negative-balance losses, the academy uses the full Stripe Dashboard, Stripe's
   * hosted onboarding collects requirements (ADR 0006).
   */
  createConnectAccount(p: {
    country: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
  /** A one-time hosted onboarding link (expires in minutes; ask again for a fresh one). */
  createAccountLink(p: {
    accountRef: string;
    refreshUrl: string;
    returnUrl: string;
  }): Promise<{ url: string; expiresAt: number }>;
  retrieveAccount(ref: string): Promise<ConnectAccountState>;
  /**
   * "I already have a Stripe account" (Connect OAuth, Standard): trade the one-time `code` Stripe
   * returned for the academy's existing `acct_…`. Only the id is kept (no OAuth tokens).
   */
  exchangeOAuthCode(code: string): Promise<{ id: string }>;
  /** Recent payouts of the connected account to its bank. */
  listPayouts(accountRef: string, limit: number): Promise<ConnectPayout[]>;
  /**
   * The money movements one payout carried (M4, R1-35): Stripe's balance transactions with
   * `payout=<po_…>`, the payout's own line left out. Amounts in minor units; the charge's or
   * refund's PaymentIntent id only, so the caller can match it to an invoice. Newest first.
   */
  listPayoutTransactions(
    accountRef: string,
    payoutRef: string,
    limit: number,
  ): Promise<{ transactions: PayoutTransaction[]; hasMore: boolean }>;
  /** The connected account's Stripe balance per currency (available + pending), for reconciliation. */
  retrieveBalance(accountRef: string): Promise<ConnectBalanceLine[]>;
  /**
   * Answers a dispute with text evidence (`evidence[…]`) on the account it was charged on, and
   * submits it to the bank (final, once). File fields carry ids from `uploadDisputeFile`.
   */
  submitDisputeEvidence(p: {
    disputeRef: string;
    accountRef: string | null;
    evidence: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ status: string }>;
  /** Concedes a dispute at the provider (`POST /disputes/:id/close`): the bank is told, the funds stay withdrawn. */
  closeDispute(p: {
    disputeRef: string;
    accountRef: string | null;
    idempotencyKey: string;
  }): Promise<{ status: string }>;
  /** Uploads one evidence file (Stripe Files, `purpose=dispute_evidence`) to the dispute's account. */
  uploadDisputeFile(p: {
    accountRef: string | null;
    name: string;
    mime: string;
    bytes: Uint8Array;
    idempotencyKey: string;
  }): Promise<{ id: string }>;

  // --- Stripe Terminal (ACA-2792 wave h5): always ON the academy's connected account ---
  /**
   * A connection token for the staff app's Stripe Terminal SDK, limited to the reader location
   * `locationRef` (`tml_…`) on the account. Short-lived and handed to the SDK once: never stored,
   * logged or audited by us.
   */
  createTerminalConnectionToken(p: {
    accountRef: string;
    locationRef: string;
    idempotencyKey: string;
  }): Promise<{ secret: string }>;
  /** A Stripe Terminal location (the desk's address, which Stripe needs for readers) on the account. */
  createTerminalLocation(p: {
    accountRef: string;
    displayName: string;
    address: TerminalLocationAddress;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
}

/** The address of a Stripe Terminal location: the academy's desk, never a person's address. */
export interface TerminalLocationAddress {
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  /** ISO 3166 alpha-2, upper case. */
  country: string;
}

export interface ChargeAccount {
  accountRef: string;
  applicationFeeMinor: number;
}

export interface ConnectAccountState {
  id: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  currentlyDue: string[];
  /**
   * The payout bank account and schedule, read from the same Account object on a status read
   * (`retrieveAccount`). Display only: never stored (`saveAccountState` picks its own fields),
   * never logged. Absent from webhook-built states.
   */
  payout?: PayoutDetails;
}

/** The connected account's payout bank account (last 4 and bank name only) and schedule. */
export interface PayoutDetails {
  /** The bank Stripe pays out to in the account's default currency (CN-17). */
  bank: { last4: string; bankName: string | null } | null;
  schedule: PayoutSchedule | null;
  /**
   * One bank per payout currency (Stripe's `default_for_currency` one, else the first in that
   * currency), so a payout shows the bank of its own currency (CN-17). Absent when the provider
   * did not list them (the fake): then only `bank` is known.
   */
  banks?: PayoutBank[];
}

/** A payout bank for one currency: last 4 and bank name only. */
export interface PayoutBank {
  /** ISO 4217, lower case as Stripe sends it. */
  currency: string;
  last4: string;
  bankName: string | null;
}

export interface PayoutSchedule {
  interval: "manual" | "daily" | "weekly" | "monthly";
  /** Working days between a payment and its payout (`delay_days`); null when manual. */
  delayDays: number | null;
  /** `monday` … `friday`, for a weekly schedule. */
  weeklyAnchor: string | null;
  /** 1 to 31, for a monthly schedule. */
  monthlyAnchor: number | null;
}

/** Stripe's payout `failure_code` as a fixed set the console words; anything new is `other`. */
export type PayoutFailureCode =
  | "account_closed"
  | "account_frozen"
  | "bank_account_restricted"
  | "bank_ownership_changed"
  | "could_not_process"
  | "debit_not_authorized"
  | "declined"
  | "incorrect_account_holder_address"
  | "incorrect_account_holder_name"
  | "incorrect_account_holder_tax_id"
  | "insufficient_funds"
  | "invalid_account_number"
  | "invalid_currency"
  | "no_account"
  | "unsupported_card"
  | "other";

const PAYOUT_FAILURE_CODES: readonly string[] = [
  "account_closed",
  "account_frozen",
  "bank_account_restricted",
  "bank_ownership_changed",
  "could_not_process",
  "debit_not_authorized",
  "declined",
  "incorrect_account_holder_address",
  "incorrect_account_holder_name",
  "incorrect_account_holder_tax_id",
  "insufficient_funds",
  "invalid_account_number",
  "invalid_currency",
  "no_account",
  "unsupported_card",
  "other",
];

/** Stripe's code → the fixed union; null when the payout did not fail. */
export function payoutFailureCode(raw: string | null | undefined): PayoutFailureCode | null {
  if (!raw) return null;
  return PAYOUT_FAILURE_CODES.includes(raw) ? (raw as PayoutFailureCode) : "other";
}

/**
 * Stripe's Account object → the payout bank (last 4, bank name) for the account's default
 * currency, one bank per payout currency, and the schedule. Nothing else is kept (CN-17).
 */
export function payoutDetailsOf(a: {
  default_currency?: string | null;
  external_accounts?: {
    data?: {
      object?: string;
      last4?: string;
      bank_name?: string | null;
      currency?: string | null;
      default_for_currency?: boolean;
    }[];
  } | null;
  settings?: {
    payouts?: {
      schedule?: {
        interval?: string;
        delay_days?: number;
        weekly_anchor?: string;
        monthly_anchor?: number;
      };
    };
  } | null;
}): PayoutDetails {
  const banks = (a.external_accounts?.data ?? []).filter(
    (x) => (x.object ?? "bank_account") === "bank_account" && typeof x.last4 === "string",
  );
  const cur = (x: { currency?: string | null }) => (x.currency ?? "").toLowerCase();
  // Per currency: the bank Stripe pays that currency to, else the first one in it.
  const byCurrency = new Map<string, (typeof banks)[number]>();
  for (const x of banks) {
    const c = cur(x);
    if (!c) continue;
    const held = byCurrency.get(c);
    if (!held || (x.default_for_currency && !held.default_for_currency)) byCurrency.set(c, x);
  }
  const home = (a.default_currency ?? "").toLowerCase();
  // The account's own currency first; a bank with no currency on it only when none matches.
  const bank =
    (home ? byCurrency.get(home) : undefined) ??
    banks.find((x) => x.default_for_currency) ??
    banks[0];
  const shown = (x: (typeof banks)[number]) => ({
    last4: x.last4!.slice(-4),
    bankName: x.bank_name?.slice(0, 80) ?? null,
  });
  const sc = a.settings?.payouts?.schedule;
  const interval =
    sc?.interval === "manual" ||
    sc?.interval === "daily" ||
    sc?.interval === "weekly" ||
    sc?.interval === "monthly"
      ? sc.interval
      : null;
  return {
    bank: bank ? shown(bank) : null,
    banks: [...byCurrency].map(([currency, x]) => ({ currency, ...shown(x) })),
    schedule: interval
      ? {
          interval,
          delayDays: interval === "manual" ? null : (sc?.delay_days ?? null),
          weeklyAnchor: interval === "weekly" ? (sc?.weekly_anchor ?? null) : null,
          monthlyAnchor: interval === "monthly" ? (sc?.monthly_anchor ?? null) : null,
        }
      : null,
  };
}

export interface ConnectPayout {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  arrivalDate: string;
  createdAt: string;
  /** Why the payout failed (Stripe's `failure_code`, as a fixed union); null otherwise. */
  failureCode?: PayoutFailureCode | null;
  /**
   * The bank's own reference for the payout (Stripe's `trace_id`, M5, R1-35), only where the
   * bank returned one (`trace_id.status` "supported"); null while pending or where the bank
   * gives none. Not every bank returns one (UAE banks were not checked).
   */
  bankReference?: string | null;
}

/** Stripe's `trace_id` as a short printable reference, or null where the bank gave none. */
export function payoutBankReference(
  t: { status?: string | null; value?: string | null } | null | undefined,
): string | null {
  if (!t || t.status !== "supported" || typeof t.value !== "string") return null;
  const v = t.value.trim();
  return /^[\x21-\x7e]{1,64}$/.test(v) ? v : null;
}

/** What one balance transaction inside a payout was, as a fixed set the console words. */
export type PayoutTransactionKind = "payment" | "refund" | "dispute" | "fee" | "other";

/** One money movement inside a payout (Stripe balance transaction), minor units. */
export interface PayoutTransaction {
  /** Stripe's balance transaction id (`txn_…`). */
  id: string;
  kind: PayoutTransactionKind;
  /** Signed: a payment is positive, a refund or dispute negative. */
  grossMinor: number;
  /** Stripe's fees on it (positive: taken from the academy). */
  feeMinor: number;
  /** gross − fee, what the payout carried for it. */
  netMinor: number;
  currency: string;
  createdAt: string;
  /** The PaymentIntent (`pi_…`) behind a payment or refund, when Stripe names one. */
  paymentIntentRef: string | null;
}

/** Stripe's balance transaction `type` → the fixed kind; `payout` lines are dropped (null). */
export function payoutTransactionKind(type: string): PayoutTransactionKind | null {
  switch (type) {
    case "payout":
    case "payout_cancel":
    case "payout_failure":
      return null;
    case "charge":
    case "payment":
      return "payment";
    case "refund":
    case "payment_refund":
    case "payment_failure_refund":
      return "refund";
    case "adjustment": // a dispute's withdrawal or reinstatement (narrowed by its source)
      return "dispute";
    case "stripe_fee":
    case "application_fee":
    case "application_fee_refund":
      return "fee";
    default:
      return "other";
  }
}

/** A payout id as Stripe writes it; anything else is refused before it reaches Stripe. */
export const PAYOUT_REF = /^po_[A-Za-z0-9_]{1,96}$/;

export interface ConnectBalanceLine {
  currency: string;
  availableMinor: number;
  pendingMinor: number;
}

export interface CardDetails {
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

/**
 * What a failed charge call tells us: the provider's code (`card_declined`,
 * `authentication_required`, ...) and, when Stripe left a PaymentIntent behind, its id and secret.
 * Null when `e` is not a provider error. A decline or an authentication demand is a recorded
 * attempt, never an exception that rolls back unrelated work.
 */
export function cardFailure(e: unknown): {
  code: string;
  intent: { id: string; clientSecret: string | null; status: string | null } | null;
} | null {
  if (!(e instanceof APIError) || !e.message.startsWith("card provider: ")) return null;
  const d = e.details as {
    paymentIntent?: { id: string; clientSecret: string | null; status?: string };
  } | null;
  return {
    code: e.message.slice("card provider: ".length),
    intent: d?.paymentIntent
      ? {
          id: d.paymentIntent.id,
          clientSecret: d.paymentIntent.clientSecret ?? null,
          status: d.paymentIntent.status ?? null,
        }
      : null,
  };
}

const fakeId = (prefix: string, key: string) =>
  `${prefix}_fake_${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

/**
 * What the fake "Stripe" holds per connected account — set by reconciliation tests (a dashboard
 * refund, a failed payout); empty otherwise.
 */
export const fakeStripeState = {
  balances: new Map<string, ConnectBalanceLine[]>(),
  /** A dashboard refund's settlement (refund ref → currency + rate); none = pending. */
  refundSettlements: new Map<string, { currency: string; exchangeRate: number | null }>(),
  payouts: new Map<string, ConnectPayout[]>(),
  /** The money movements per payout (payout ref → transactions, newest first). */
  payoutTransactions: new Map<string, PayoutTransaction[]>(),
  /** The payout bank and schedule per connected account (account ref → details). */
  payoutDetails: new Map<string, PayoutDetails>(),
  /** Evidence fields each dispute was submitted with (dispute ref → fields). */
  disputes: new Map<string, Record<string, string>>(),
  /** Cards and Customers the provider no longer has (detached / deleted, or seeded as gone). */
  gone: new Set<string>(),
};

/** Test double: no network, deterministic ids, intents wait for a (signed) webhook to settle. */
export const fakeProvider: PaymentProvider = {
  name: "fake",
  async createPaymentIntent(p) {
    const id = fakeId("pi", p.idempotencyKey);
    return {
      id,
      clientSecret: `${id}_secret_fake`,
      status: p.paymentMethodRef ? "processing" : "requires_payment_method",
    };
  },
  async refund(p) {
    return { id: fakeId("re", p.idempotencyKey), status: "succeeded" };
  },
  async createCustomer(p) {
    return { id: fakeId("cus", p.idempotencyKey) };
  },
  async createSetupIntent(p) {
    const id = fakeId("seti", p.idempotencyKey);
    return { id, clientSecret: `${id}_secret_fake`, status: "requires_payment_method" };
  },
  async refundSettlement(p) {
    return fakeStripeState.refundSettlements.get(p.refundRef) ?? null;
  },
  async retrievePaymentMethod() {
    return { brand: "visa", last4: "4242", expMonth: 12, expYear: 2034 };
  },
  async detachPaymentMethod(p) {
    if (fakeStripeState.gone.has(p.paymentMethodRef)) return { outcome: "gone" };
    fakeStripeState.gone.add(p.paymentMethodRef);
    return { outcome: "detached" };
  },
  async deleteCustomer(p) {
    if (fakeStripeState.gone.has(p.customerRef)) return { outcome: "gone" };
    fakeStripeState.gone.add(p.customerRef);
    return { outcome: "deleted" };
  },
  async processingFee(p) {
    // A stand-in for Stripe's card rate (2.9 % + 1.00, integer half-up) so wallet tests reconcile.
    return {
      feeMinor: Math.floor((p.amountMinor * 290 + 5_000) / 10_000) + 100,
      currency: p.currency,
      exchangeRate: null,
    };
  },
  async createConnectAccount(p) {
    return { id: fakeId("acct", p.idempotencyKey) };
  },
  async createAccountLink(p) {
    return {
      url: `https://connect.stripe.test/setup/${encodeURIComponent(p.accountRef)}`,
      expiresAt: Math.floor(Date.now() / 1000) + 300,
    };
  },
  async exchangeOAuthCode(code) {
    return { id: fakeId("acct", `oauth:${code}`) };
  },
  async retrieveAccount(ref) {
    // A fresh fake account has submitted nothing; the signed `account.updated` webhook moves it.
    return {
      id: ref,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      currentlyDue: ["external_account", "business_profile.url"],
      payout: fakeStripeState.payoutDetails.get(ref) ?? { bank: null, schedule: null },
    };
  },
  async listPayouts(accountRef) {
    return fakeStripeState.payouts.get(accountRef) ?? [];
  },
  async listPayoutTransactions(accountRef, payoutRef, limit) {
    // Only a payout of this account has movements (Stripe answers on the `Stripe-Account`).
    const own = (fakeStripeState.payouts.get(accountRef) ?? []).some((p) => p.id === payoutRef);
    const all = own ? (fakeStripeState.payoutTransactions.get(payoutRef) ?? []) : [];
    return { transactions: all.slice(0, limit), hasMore: all.length > limit };
  },
  async retrieveBalance(accountRef) {
    return fakeStripeState.balances.get(accountRef) ?? [];
  },
  async submitDisputeEvidence(p) {
    fakeStripeState.disputes.set(p.disputeRef, p.evidence);
    return { status: "under_review" };
  },
  async closeDispute(p) {
    fakeStripeState.disputes.set(p.disputeRef, { closed: "true" });
    return { status: "lost" };
  },
  async uploadDisputeFile(p) {
    return { id: fakeId("file", p.idempotencyKey) };
  },
  async createTerminalConnectionToken(p) {
    // A placeholder in Stripe's `pst_` shape, never a real secret; one per request key.
    return { secret: fakeId("pst_test", `${p.accountRef}:${p.locationRef}:${p.idempotencyKey}`) };
  },
  async createTerminalLocation(p) {
    return { id: fakeId("tml", `${p.accountRef}:${p.idempotencyKey}`) };
  },
};

/** Our evidence kinds → Stripe's dispute text fields; anything else is `uncategorized_text`. */
const EVIDENCE_FIELD: Record<string, string> = {
  attendance_record: "access_activity_log",
  cancellation_policy: "cancellation_policy_disclosure",
  service_documentation: "product_description",
};
/** Stripe caps each text field. */
const EVIDENCE_FIELD_MAX = 20_000;

/**
 * The dispute's evidence list → Stripe's `evidence[…]` text fields. Entries sharing a field are
 * joined (name, then text) so none overwrites another. Files: see `disputeEvidenceFileSlots`.
 */
export function disputeEvidenceFields(
  evidence: readonly { kind: string; name: string; text?: string }[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of evidence) {
    const field = EVIDENCE_FIELD[e.kind] ?? "uncategorized_text";
    const block = e.text ? `${e.name}\n${e.text}` : e.name;
    out[field] = out[field] ? `${out[field]}\n\n${block}` : block;
  }
  for (const k of Object.keys(out)) out[k] = out[k]!.slice(0, EVIDENCE_FIELD_MAX);
  return out;
}

/** Our evidence kinds → Stripe's dispute file fields (one file each); the rest is `uncategorized_file`. */
const EVIDENCE_FILE_FIELD: Record<string, string> = {
  receipt: "receipt",
  customer_communication: "customer_communication",
  cancellation_policy: "cancellation_policy",
  service_documentation: "service_documentation",
  attendance_record: "service_documentation",
};
/** File types Stripe takes as dispute evidence. */
export const DISPUTE_FILE_MIMES = new Set(["application/pdf", "image/jpeg", "image/png"]);
/** Stripe's limit on the combined size of a dispute's evidence files. */
export const DISPUTE_FILES_MAX_BYTES = 4_500_000;

/**
 * The dispute's files → Stripe file fields. Each field takes one file: a file whose own field is
 * taken goes to `uncategorized_file`; when that is taken too it lands in `overflow` (refused on add).
 */
export function disputeEvidenceFileSlots(evidence: readonly { kind: string; fileId?: string }[]): {
  slots: Record<string, string>;
  overflow: string[];
} {
  const slots: Record<string, string> = {};
  const overflow: string[] = [];
  for (const e of evidence) {
    if (!e.fileId) continue;
    const field = EVIDENCE_FILE_FIELD[e.kind] ?? "uncategorized_file";
    if (!slots[field]) slots[field] = e.fileId;
    else if (!slots.uncategorized_file) slots.uncategorized_file = e.fileId;
    else overflow.push(e.fileId);
  }
  return { slots, overflow };
}

function form(
  o: Record<string, string | number | boolean | undefined | Record<string, string>>,
): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    if (typeof v === "object")
      for (const [mk, mv] of Object.entries(v))
        parts.push(`${encodeURIComponent(`${k}[${mk}]`)}=${encodeURIComponent(mv)}`);
    else parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join("&");
}

/** Stripe's Account object → the flags we keep (ids and requirement keys only). */
export function accountState(a: {
  id: string;
  charges_enabled?: boolean;
  payouts_enabled?: boolean;
  details_submitted?: boolean;
  requirements?: { currently_due?: string[] } | null;
}): ConnectAccountState {
  return {
    id: a.id,
    chargesEnabled: !!a.charges_enabled,
    payoutsEnabled: !!a.payouts_enabled,
    detailsSubmitted: !!a.details_submitted,
    currentlyDue: [...(a.requirements?.currently_due ?? [])].slice(0, 50),
  };
}

/** The REST provider (exported for request-shape tests with a stubbed fetch; no network). */
export function stripeProvider(key: string): PaymentProvider {
  const keyKind = stripeKeyKind(key);
  /** A response whose `livemode` disagrees with the key (or is live outside production) is refused. */
  const checkLivemode = (json: unknown) => {
    if (keyKind)
      assertResponseLivemode(json, keyKind, () =>
        APIError.unavailable("payment provider answered in the wrong mode; refused"),
      );
  };
  async function get<T>(path: string, stripeAccount?: string | null): Promise<T> {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      headers: {
        authorization: `Bearer ${key}`,
        ...(stripeAccount ? { "stripe-account": stripeAccount } : {}),
      },
    });
    const json = (await r.json()) as T & { error?: { code?: string } };
    if (!r.ok) throw APIError.unavailable(`card provider: ${json.error?.code ?? r.status}`);
    checkLivemode(json);
    return json;
  }
  async function call<T>(
    path: string,
    body: string,
    idempotencyKey: string,
    stripeAccount?: string | null,
  ): Promise<T> {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/x-www-form-urlencoded",
        "idempotency-key": idempotencyKey,
        ...(stripeAccount ? { "stripe-account": stripeAccount } : {}),
      },
      body,
    });
    const json = (await r.json()) as T & {
      error?: {
        message?: string;
        code?: string;
        decline_code?: string;
        type?: string;
        payment_intent?: { id?: string; client_secret?: string | null; status?: string };
      };
    };
    if (!r.ok) {
      const code = json.error?.decline_code ?? json.error?.code ?? String(r.status);
      // Only a real card error (402 / card_error) or an authentication demand is a card failure. A 5xx,
      // a 429, an auth or configuration error says nothing about the card: the charge may even have
      // gone through, so the caller must not record a decline (see `cardFailure`).
      const cardError =
        r.status === 402 ||
        json.error?.type === "card_error" ||
        json.error?.code === "authentication_required";
      if (!cardError) throw APIError.unavailable(`payment provider unavailable: ${r.status}`);
      const err = APIError.unavailable(`card provider: ${code}`);
      // A card error on a PaymentIntent leaves the intent behind (it can be confirmed again with
      // another card): hand its id and secret to the caller, which records the failed attempt.
      const pi = json.error?.payment_intent;
      if (pi?.id)
        throw err.withDetails({
          paymentIntent: { id: pi.id, clientSecret: pi.client_secret ?? null, status: pi.status },
        });
      throw err;
    }
    checkLivemode(json);
    return json;
  }
  /**
   * A call whose "no such object" is an answer (account erasure): null on a 404 or
   * `resource_missing`, the object otherwise; any other failure throws (never a card failure).
   */
  async function orGone<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    stripeAccount: string | null,
    idempotencyKey?: string,
  ): Promise<T | null> {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
        ...(stripeAccount ? { "stripe-account": stripeAccount } : {}),
      },
      ...(method === "POST" ? { body: "" } : {}),
    });
    const json = (await r.json()) as T & { error?: { code?: string } };
    if (r.status === 404 || json.error?.code === "resource_missing") return null;
    if (!r.ok) throw APIError.unavailable(`payment provider unavailable: ${r.status}`);
    checkLivemode(json);
    return json;
  }
  return {
    name: "stripe",
    async createPaymentIntent(p) {
      // Never changed at charge time: an amount the provider would refuse is refused here.
      const bad = providerAmountProblem(p.amountMinor, p.currency);
      if (bad) throw coded.invalidArgument("commerce_card_amount_not_accepted", bad);
      const pi = await call<{ id: string; client_secret: string | null; status: string }>(
        "payment_intents",
        form({
          amount: p.amountMinor,
          currency: p.currency.toLowerCase(),
          payment_method: p.paymentMethodRef ?? undefined,
          customer: p.customerRef ?? undefined,
          confirm: p.paymentMethodRef ? true : undefined,
          // Off-session only for the scheduled run (nobody is there to complete 3-D Secure). A
          // payer paying in the app is on-session: `requires_action` comes back with the client
          // secret and the device finishes the authentication.
          off_session: p.paymentMethodRef && p.offSession ? true : undefined,
          // A desk card-present payment: the reader's types only, captured at once (Terminal).
          "payment_method_types[0]": p.cardPresent ? "card_present" : undefined,
          capture_method: p.cardPresent ? "automatic" : undefined,
          "automatic_payment_methods[enabled]":
            p.paymentMethodRef || p.cardPresent ? undefined : true,
          application_fee_amount: p.onAccount?.applicationFeeMinor || undefined,
          metadata: p.metadata,
        }),
        p.idempotencyKey,
        p.onAccount?.accountRef,
      );
      return { id: pi.id, clientSecret: pi.client_secret, status: pi.status };
    },
    async refund(p) {
      const re = await call<{
        id: string;
        status: string;
        balance_transaction?: { currency: string; exchange_rate?: number | null } | string | null;
      }>(
        "refunds",
        form({
          payment_intent: p.paymentIntentRef,
          amount: p.amountMinor,
          refund_application_fee: p.accountRef ? true : undefined,
          metadata: p.metadata,
          "expand[]": "balance_transaction",
        }),
        p.idempotencyKey,
        p.accountRef,
      );
      const bt = typeof re.balance_transaction === "object" ? re.balance_transaction : null;
      return {
        id: re.id,
        status: re.status,
        settlement: bt
          ? { currency: bt.currency.toUpperCase(), exchangeRate: bt.exchange_rate ?? null }
          : null,
      };
    },
    async createCustomer(p) {
      const c = await call<{ id: string }>(
        "customers",
        form({ metadata: p.metadata }),
        p.idempotencyKey,
        p.accountRef,
      );
      return { id: c.id };
    },
    async createSetupIntent(p) {
      const si = await call<{ id: string; client_secret: string | null; status: string }>(
        "setup_intents",
        form({
          customer: p.customerRef,
          usage: "off_session",
          "automatic_payment_methods[enabled]": true,
          metadata: p.metadata,
        }),
        p.idempotencyKey,
        p.accountRef,
      );
      return { id: si.id, clientSecret: si.client_secret, status: si.status };
    },
    async createConnectAccount(p) {
      const a = await call<{ id: string }>(
        "accounts",
        form({
          country: p.country,
          // https://docs.stripe.com/api/accounts/create#create_account-controller (no legacy `type`)
          "controller[fees][payer]": "account",
          "controller[losses][payments]": "stripe",
          "controller[requirement_collection]": "stripe",
          "controller[stripe_dashboard][type]": "full",
          "capabilities[card_payments][requested]": true,
          "capabilities[transfers][requested]": true,
          metadata: p.metadata,
        }),
        p.idempotencyKey,
      );
      return { id: a.id };
    },
    async createAccountLink(p) {
      const l = await call<{ url: string; expires_at: number }>(
        "account_links",
        form({
          account: p.accountRef,
          refresh_url: p.refreshUrl,
          return_url: p.returnUrl,
          type: "account_onboarding",
        }),
        `link:${p.accountRef}:${Math.floor(Date.now() / 60_000)}`,
      );
      return { url: l.url, expiresAt: l.expires_at };
    },
    async exchangeOAuthCode(code) {
      const r = await fetch("https://connect.stripe.com/oauth/token", {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: form({ grant_type: "authorization_code", code }),
      });
      const json = (await r.json()) as {
        stripe_user_id?: string;
        livemode?: boolean;
        error?: string;
      };
      if (r.ok) checkLivemode({ id: json.stripe_user_id, livemode: json.livemode });
      if (!r.ok || !json.stripe_user_id)
        throw coded.failedPrecondition(
          "commerce_stripe_did_not_accept_that_connection_start",
          "Stripe didn't accept that connection. Start again from Academorix Pay.",
        );
      return { id: json.stripe_user_id };
    },
    async retrieveAccount(ref) {
      const a = await get<{
        id: string;
        charges_enabled?: boolean;
        payouts_enabled?: boolean;
        details_submitted?: boolean;
        requirements?: { currently_due?: string[] };
        default_currency?: string | null;
        external_accounts?: Parameters<typeof payoutDetailsOf>[0]["external_accounts"];
        settings?: Parameters<typeof payoutDetailsOf>[0]["settings"];
      }>(`accounts/${encodeURIComponent(ref)}`);
      return { ...accountState(a), payout: payoutDetailsOf(a) };
    },
    async submitDisputeEvidence(p) {
      const d = await call<{ status: string }>(
        `disputes/${encodeURIComponent(p.disputeRef)}`,
        form({ evidence: p.evidence, submit: true }),
        p.idempotencyKey,
        p.accountRef,
      );
      return { status: d.status };
    },
    async closeDispute(p) {
      const d = await call<{ status: string }>(
        `disputes/${encodeURIComponent(p.disputeRef)}/close`,
        "",
        p.idempotencyKey,
        p.accountRef,
      );
      return { status: d.status };
    },
    async uploadDisputeFile(p) {
      const body = new FormData();
      body.set("purpose", "dispute_evidence");
      body.set("file", new Blob([p.bytes], { type: p.mime }), p.name);
      const r = await fetch("https://files.stripe.com/v1/files", {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "idempotency-key": p.idempotencyKey,
          ...(p.accountRef ? { "stripe-account": p.accountRef } : {}),
        },
        body,
      });
      const json = (await r.json()) as {
        id: string;
        livemode?: boolean;
        error?: { code?: string };
      };
      if (!r.ok) throw APIError.unavailable(`card provider: ${json.error?.code ?? r.status}`);
      checkLivemode(json);
      return { id: json.id };
    },
    async createTerminalConnectionToken(p) {
      const token = await call<{ secret: string }>(
        "terminal/connection_tokens",
        form({ location: p.locationRef }),
        p.idempotencyKey,
        p.accountRef,
      );
      return { secret: token.secret };
    },
    async createTerminalLocation(p) {
      const address: Record<string, string> = {
        line1: p.address.line1,
        city: p.address.city,
        country: p.address.country,
      };
      if (p.address.line2) address["line2"] = p.address.line2;
      if (p.address.state) address["state"] = p.address.state;
      if (p.address.postalCode) address["postal_code"] = p.address.postalCode;
      const location = await call<{ id: string }>(
        "terminal/locations",
        form({ display_name: p.displayName, address, metadata: p.metadata }),
        p.idempotencyKey,
        p.accountRef,
      );
      return { id: location.id };
    },
    async listPayouts(accountRef, limit) {
      const r = await get<{
        data: {
          id: string;
          amount: number;
          currency: string;
          status: string;
          arrival_date: number;
          created: number;
          failure_code?: string | null;
          trace_id?: { status?: string | null; value?: string | null } | null;
        }[];
      }>(`payouts?limit=${Math.min(100, Math.max(1, limit))}`, accountRef);
      return r.data.map((x) => ({
        id: x.id,
        amountMinor: x.amount,
        currency: x.currency.toUpperCase(),
        status: x.status,
        arrivalDate: new Date(x.arrival_date * 1000).toISOString().slice(0, 10),
        createdAt: new Date(x.created * 1000).toISOString(),
        failureCode: payoutFailureCode(x.failure_code),
        bankReference: payoutBankReference(x.trace_id),
      }));
    },
    async listPayoutTransactions(accountRef, payoutRef, limit) {
      if (!PAYOUT_REF.test(payoutRef)) return { transactions: [], hasMore: false };
      const r = await get<{
        has_more?: boolean;
        data: {
          id: string;
          type: string;
          amount: number;
          fee: number;
          net: number;
          currency: string;
          created: number;
          source?: string | { object?: string; payment_intent?: string | null } | null;
        }[];
      }>(
        `balance_transactions?payout=${encodeURIComponent(payoutRef)}&limit=${Math.min(100, Math.max(1, limit))}&expand[]=data.source`,
        accountRef,
      );
      const transactions: PayoutTransaction[] = [];
      for (const x of r.data) {
        let kind = payoutTransactionKind(x.type);
        if (!kind) continue;
        // An adjustment is a dispute only when its source is one (a withdrawal or reinstatement).
        const obj = x.source && typeof x.source === "object" ? x.source.object : undefined;
        if (kind === "dispute" && obj !== "dispute") kind = "other";
        const pi =
          x.source && typeof x.source === "object" && typeof x.source.payment_intent === "string"
            ? x.source.payment_intent
            : null;
        transactions.push({
          id: x.id,
          kind,
          grossMinor: x.amount,
          feeMinor: x.fee,
          netMinor: x.net,
          currency: x.currency.toUpperCase(),
          createdAt: new Date(x.created * 1000).toISOString(),
          paymentIntentRef: pi,
        });
      }
      return { transactions, hasMore: !!r.has_more };
    },
    async retrieveBalance(accountRef) {
      const b = await get<{
        available: { amount: number; currency: string }[];
        pending: { amount: number; currency: string }[];
      }>("balance", accountRef);
      const by = new Map<string, ConnectBalanceLine>();
      const line = (c: string) => {
        const cur = c.toUpperCase();
        const l = by.get(cur) ?? { currency: cur, availableMinor: 0, pendingMinor: 0 };
        by.set(cur, l);
        return l;
      };
      for (const x of b.available ?? []) line(x.currency).availableMinor += x.amount;
      for (const x of b.pending ?? []) line(x.currency).pendingMinor += x.amount;
      return [...by.values()];
    },
    async processingFee(p) {
      const pi = await get<{
        latest_charge?: {
          balance_transaction?: {
            currency: string;
            exchange_rate?: number | null;
            fee_details?: { amount: number; type: string }[];
          } | null;
        } | null;
      }>(
        `payment_intents/${encodeURIComponent(p.paymentIntentRef)}?expand[]=latest_charge.balance_transaction`,
        p.accountRef,
      );
      const bt = pi.latest_charge?.balance_transaction;
      if (!bt) return null;
      const feeMinor = (bt.fee_details ?? [])
        .filter((f) => f.type !== "application_fee")
        .reduce((s, f) => s + f.amount, 0);
      return {
        feeMinor,
        currency: bt.currency.toUpperCase(),
        exchangeRate: bt.exchange_rate ?? null,
      };
    },
    async refundSettlement(p) {
      const re = await get<{
        balance_transaction?: { currency: string; exchange_rate?: number | null } | string | null;
      }>(`refunds/${encodeURIComponent(p.refundRef)}?expand[]=balance_transaction`, p.accountRef);
      const bt = typeof re.balance_transaction === "object" ? re.balance_transaction : null;
      return bt
        ? { currency: bt.currency.toUpperCase(), exchangeRate: bt.exchange_rate ?? null }
        : null;
    },
    async retrievePaymentMethod(ref, accountRef) {
      const pm = await get<{
        card?: { brand?: string; last4?: string; exp_month?: number; exp_year?: number };
      }>(`payment_methods/${encodeURIComponent(ref)}`, accountRef ?? undefined);
      return {
        brand: pm.card?.brand ?? "visa",
        last4: pm.card?.last4 ?? null,
        expMonth: pm.card?.exp_month ?? null,
        expYear: pm.card?.exp_year ?? null,
      };
    },
    async detachPaymentMethod(p) {
      const path = `payment_methods/${encodeURIComponent(p.paymentMethodRef)}`;
      // Stripe refuses to detach a card that is attached to nobody: read first, so a card already
      // detached (or gone with its deleted Customer) counts as done.
      const pm = await orGone<{ customer?: string | { id: string } | null }>(
        "GET",
        path,
        p.accountRef,
      );
      if (!pm?.customer) return { outcome: "gone" };
      const out = await orGone<{ id: string }>(
        "POST",
        `${path}/detach`,
        p.accountRef,
        p.idempotencyKey,
      );
      return { outcome: out ? "detached" : "gone" };
    },
    async deleteCustomer(p) {
      const out = await orGone<{ id: string; deleted?: boolean }>(
        "DELETE",
        `customers/${encodeURIComponent(p.customerRef)}`,
        p.accountRef,
      );
      return { outcome: out ? "deleted" : "gone" };
    },
  };
}

export { isProduction };

/** The platform's Connect client id, or undefined when this environment has none set. */
export const connectClientId = () => readAppSecret(stripeConnectClientId);

let providerOverride: PaymentProvider | null = null;

/**
 * The test seam (provider-fakes brief): `fakeStripe()` swaps the provider. Refuses outside
 * `encore test` and previews.
 */
export function overridePaymentProvider(impl: PaymentProvider | null) {
  if (impl) assertFakesAllowed("overridePaymentProvider");
  providerOverride = impl;
}

/**
 * The configured provider. Never a live key outside production. A preview (row 14.25,
 * services/lib/provider-mode.ts) always answers from the deterministic `fakeProvider`.
 */
export function paymentProvider(): PaymentProvider {
  if (providerOverride) return providerOverride;
  if (fakeProviders()) return fakeProvider;
  const key = readAppSecret(stripeSecretKey)?.trim() || undefined;
  if (!key) {
    if (isLocal()) return fakeProvider;
    throw coded.failedPrecondition(
      "commerce_card_payments_are_not_configured_for_this",
      "card payments are not configured for this environment",
    );
  }
  const verdict = checkStripeKey(key, "primary", env());
  if (!verdict.ok)
    throw coded.failedPrecondition(
      verdict.reason === "unrecognised"
        ? "commerce_stripe_failed_precondition"
        : "commerce_live_stripe_key_is_refused_outside",
      verdict.message,
    );
  return stripeProvider(key);
}

/**
 * The key a payment call uses (pure, so the rule is unit-tested). A sandbox takes only a TEST key,
 * in any environment; a live academy takes the platform key, which outside production must be a
 * test key too. Returns the refusal (a message a person can act on) or the key to use.
 */
export function stripeKeyFor(p: {
  sandbox: boolean;
  liveKey: string | undefined;
  testKey: string | undefined;
  production: boolean;
}): { key: string } | { refusal: string } | { fake: true } {
  if (p.sandbox) {
    if (!p.testKey) return { fake: true };
    const v = checkStripeKey(p.testKey, "sandbox");
    return v.ok ? { key: p.testKey } : { refusal: v.message };
  }
  if (!p.liveKey) return { fake: true };
  // `p.production` is the repo's production definition (isProduction above); the shared guard
  // is applied against a matching environment so the rule stays one function.
  const v = checkStripeKey(
    p.liveKey,
    "primary",
    p.production
      ? { name: "production", type: "production", cloud: "encore" }
      : { name: "staging", type: "development", cloud: "encore" },
  );
  return v.ok ? { key: p.liveKey } : { refusal: v.message };
}

/** The Stripe test-mode provider a sandbox academy uses. Fake in local / test with no test key. */
export function testPaymentProvider(): PaymentProvider {
  if (providerOverride) return providerOverride;
  if (fakeProviders()) return fakeProvider;
  const r = stripeKeyFor({
    sandbox: true,
    liveKey: undefined,
    testKey: readAppSecret(stripeTestSecretKey)?.trim() || undefined,
    production: isProduction(),
  });
  if ("refusal" in r)
    throw coded.failedPrecondition("commerce_stripe_failed_precondition", r.refusal);
  if ("fake" in r) {
    if (isLocal()) return fakeProvider;
    throw coded.failedPrecondition(
      "commerce_stripe_test_payments_are_not_configured_for",
      "Stripe test payments are not configured for sandbox academies in this environment",
    );
  }
  return stripeProvider(r.key);
}

const SANDBOX_TTL_MS = 60_000;
const sandboxCache = new Map<string, { sandbox: boolean; at: number }>();

/** Is this academy a sandbox? The registry answers (never input), cached for a minute. */
export async function isSandboxTenant(tenantId: string): Promise<boolean> {
  const hit = sandboxCache.get(tenantId);
  if (hit && Date.now() - hit.at < SANDBOX_TTL_MS) return hit.sandbox;
  const sandbox = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0]?.sandbox ?? false;
  sandboxCache.set(tenantId, { sandbox, at: Date.now() });
  return sandbox;
}

/**
 * Is Stripe test-mode routing for sandbox academies on here (`envConfig().stripeSandboxRouting`)?
 * Off in staging and production until the owner turns it on: a sandbox then takes no card
 * payments (api-connect.ts refuses onboarding) and the test-mode webhook secrets are ignored.
 */
export const sandboxRoutingOn = (): boolean => envConfig().stripeSandboxRouting;

/**
 * The provider for an academy's payments. The processor switch (`payments.processor`,
 * payment-processor.ts) picks Stripe or Figentra Pay; it answers Stripe in every environment until
 * the owner records Figentra Pay's four 17 Nov conditions as met. On Stripe: test mode for a
 * sandbox, else `paymentProvider()`.
 */
export async function paymentProviderFor(tenantId: string): Promise<PaymentProvider> {
  if (providerOverride) return providerOverride;
  return adapterFor(await paymentProcessor(), {
    figentraPay: async () => figentraPayProvider(),
    stripe: async () => {
      if (!sandboxRoutingOn()) return paymentProvider();
      return (await isSandboxTenant(tenantId)) ? testPaymentProvider() : paymentProvider();
    },
  });
}

/** The sandbox (test-mode) webhook signing secrets, or undefined when unset or routing is off. */
export const testWebhookSecret = () =>
  sandboxRoutingOn() ? readAppSecret(stripeTestWebhookSecret) : undefined;
export const testConnectWebhookSecret = () =>
  sandboxRoutingOn() ? readAppSecret(stripeTestConnectWebhookSecret) : undefined;

/**
 * The webhook signing secret, or undefined (then every webhook is refused). A preview verifies
 * against the fixed `PREVIEW_SIGNING.stripeWebhook`, so recorded events can be replayed
 * (tests/e2e/preview).
 */
export const webhookSecret = () =>
  fakeProviders() ? PREVIEW_SIGNING.stripeWebhook : readAppSecret(stripeWebhookSecret);

/** The Connect webhook endpoint's signing secret, or undefined (then its webhooks are refused). */
export const connectWebhookSecret = () =>
  fakeProviders() ? PREVIEW_SIGNING.stripeWebhook : readAppSecret(stripeConnectWebhookSecret);

export {
  SIGNATURE_TOLERANCE_SECONDS,
  signStripePayload,
  verifyStripeSignature,
} from "@academorix/backend-kit/stripe-signature";
