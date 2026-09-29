import { createHmac, createHash, timingSafeEqual } from "node:crypto";

import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { secret } from "encore.dev/config";

/*
 * Stripe, without the SDK: PaymentIntents and refunds over the REST API, and webhook signature
 * verification (Stripe-Signature `t=…,v1=…`, HMAC-SHA256 over `${t}.${rawBody}`, 5-minute
 * tolerance, constant-time compare).
 *
 * Secrets (names only — a human sets each value per environment):
 *   StripeSecretKey      the API key; outside production only a TEST key (sk_test_ / rk_test_) is accepted
 *   StripeWebhookSecret  the endpoint's signing secret (whsec_…)
 *   StripeConnectWebhookSecret  the Connect endpoint's signing secret (whsec_…, events on
 *                        connected accounts: `account.updated`)
 * With no StripeSecretKey in local / test, a fake provider answers (deterministic pi_fake_… ids)
 * so `encore run` and `encore test` need no key; elsewhere card payments are refused.
 */

const stripeSecretKey = secret("StripeSecretKey");
const stripeWebhookSecret = secret("StripeWebhookSecret");
/** The Connect endpoint's signing secret (events on connected accounts arrive on their own endpoint). */
const stripeConnectWebhookSecret = secret("StripeConnectWebhookSecret");

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

const env = () => appMeta().environment;
const isLocal = () => env().cloud === "local" || env().type === "test";
const isProduction = () => env().type === "production";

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
    /** The payer's Stripe Customer (`cus_…`): required to charge a saved card off-session. */
    customerRef?: string | null;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<CreatedIntent>;
  /** A Stripe Customer for a payer (ids + metadata only; no name / email is sent). */
  createCustomer(p: { metadata: Record<string, string>; idempotencyKey: string }): Promise<{
    id: string;
  }>;
  /**
   * A SetupIntent the device's card sheet confirms to save a card for later (off-session) use.
   * The card number never reaches us; the sheet talks to Stripe with the client secret.
   */
  createSetupIntent(p: {
    customerRef: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<CreatedIntent>;
  refund(p: {
    paymentIntentRef: string;
    amountMinor: number;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string; status: string }>;
  /** Card display details of a saved PaymentMethod (brand, last 4, expiry — never the number). */
  retrievePaymentMethod(ref: string): Promise<CardDetails>;

  // --- Connect (the academy's own Stripe account; test mode until the platform is approved) ---
  /** An Express connected account for the academy (metadata: our tenant id). */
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
  /** Recent payouts of the connected account to its bank. */
  listPayouts(accountRef: string, limit: number): Promise<ConnectPayout[]>;
}

export interface ConnectAccountState {
  id: string;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  currentlyDue: string[];
}

export interface ConnectPayout {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  arrivalDate: string;
  createdAt: string;
}

export interface CardDetails {
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
}

const fakeId = (prefix: string, key: string) =>
  `${prefix}_fake_${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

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
  async retrievePaymentMethod() {
    return { brand: "visa", last4: "4242", expMonth: 12, expYear: 2034 };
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
  async retrieveAccount(ref) {
    // A fresh fake account has submitted nothing; the signed `account.updated` webhook moves it.
    return {
      id: ref,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      currentlyDue: ["external_account", "business_profile.url"],
    };
  },
  async listPayouts() {
    return [];
  },
};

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

function stripeProvider(key: string): PaymentProvider {
  async function get<T>(path: string, stripeAccount?: string): Promise<T> {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      headers: {
        authorization: `Bearer ${key}`,
        ...(stripeAccount ? { "stripe-account": stripeAccount } : {}),
      },
    });
    const json = (await r.json()) as T & { error?: { code?: string } };
    if (!r.ok) throw APIError.unavailable(`card provider: ${json.error?.code ?? r.status}`);
    return json;
  }
  async function call<T>(path: string, body: string, idempotencyKey: string): Promise<T> {
    const r = await fetch(`https://api.stripe.com/v1/${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/x-www-form-urlencoded",
        "idempotency-key": idempotencyKey,
      },
      body,
    });
    const json = (await r.json()) as T & { error?: { message?: string; code?: string } };
    if (!r.ok) throw APIError.unavailable(`card provider: ${json.error?.code ?? r.status}`);
    return json;
  }
  return {
    name: "stripe",
    async createPaymentIntent(p) {
      const pi = await call<{ id: string; client_secret: string | null; status: string }>(
        "payment_intents",
        form({
          amount: p.amountMinor,
          currency: p.currency.toLowerCase(),
          payment_method: p.paymentMethodRef ?? undefined,
          customer: p.customerRef ?? undefined,
          confirm: p.paymentMethodRef ? true : undefined,
          off_session: p.paymentMethodRef ? true : undefined,
          "automatic_payment_methods[enabled]": p.paymentMethodRef ? undefined : true,
          metadata: p.metadata,
        }),
        p.idempotencyKey,
      );
      return { id: pi.id, clientSecret: pi.client_secret, status: pi.status };
    },
    async refund(p) {
      const re = await call<{ id: string; status: string }>(
        "refunds",
        form({ payment_intent: p.paymentIntentRef, amount: p.amountMinor, metadata: p.metadata }),
        p.idempotencyKey,
      );
      return { id: re.id, status: re.status };
    },
    async createCustomer(p) {
      const c = await call<{ id: string }>(
        "customers",
        form({ metadata: p.metadata }),
        p.idempotencyKey,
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
      );
      return { id: si.id, clientSecret: si.client_secret, status: si.status };
    },
    async createConnectAccount(p) {
      const a = await call<{ id: string }>(
        "accounts",
        form({
          type: "express",
          country: p.country,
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
    async retrieveAccount(ref) {
      const a = await get<{
        id: string;
        charges_enabled?: boolean;
        payouts_enabled?: boolean;
        details_submitted?: boolean;
        requirements?: { currently_due?: string[] };
      }>(`accounts/${encodeURIComponent(ref)}`);
      return accountState(a);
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
        }[];
      }>(`payouts?limit=${Math.min(100, Math.max(1, limit))}`, accountRef);
      return r.data.map((x) => ({
        id: x.id,
        amountMinor: x.amount,
        currency: x.currency.toUpperCase(),
        status: x.status,
        arrivalDate: new Date(x.arrival_date * 1000).toISOString().slice(0, 10),
        createdAt: new Date(x.created * 1000).toISOString(),
      }));
    },
    async retrievePaymentMethod(ref) {
      const r = await fetch(
        `https://api.stripe.com/v1/payment_methods/${encodeURIComponent(ref)}`,
        {
          headers: { authorization: `Bearer ${key}` },
        },
      );
      const pm = (await r.json()) as {
        card?: { brand?: string; last4?: string; exp_month?: number; exp_year?: number };
        error?: { code?: string };
      };
      if (!r.ok) throw APIError.unavailable(`card provider: ${pm.error?.code ?? r.status}`);
      return {
        brand: pm.card?.brand ?? "visa",
        last4: pm.card?.last4 ?? null,
        expMonth: pm.card?.exp_month ?? null,
        expYear: pm.card?.exp_year ?? null,
      };
    },
  };
}

/** The configured provider. Never a live key outside production. */
export function paymentProvider(): PaymentProvider {
  const key = read(stripeSecretKey);
  if (!key) {
    if (isLocal()) return fakeProvider;
    throw APIError.failedPrecondition("card payments are not configured for this environment");
  }
  const live = key.startsWith("sk_live_") || key.startsWith("rk_live_");
  if (live && !isProduction())
    throw APIError.failedPrecondition(
      "a live Stripe key is refused outside production (test mode only)",
    );
  return stripeProvider(key);
}

/** The webhook signing secret, or undefined (then every webhook is refused). */
export const webhookSecret = () => read(stripeWebhookSecret);

/** The Connect webhook endpoint's signing secret, or undefined (then its webhooks are refused). */
export const connectWebhookSecret = () => read(stripeConnectWebhookSecret);

export const SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verify a Stripe-Signature header against the raw body. Returns null when valid, otherwise why
 * not. The body is untrusted until this returns null.
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null | undefined,
  secretValue: string,
  now: Date = new Date(),
): string | null {
  if (!header) return "missing signature";
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2) as [string, string | undefined];
    if (k === "t" && v && /^\d+$/.test(v)) t = Number(v);
    else if (k === "v1" && v && /^[0-9a-f]{64}$/.test(v)) v1.push(v);
  }
  if (t === null || v1.length === 0) return "malformed signature";
  if (Math.abs(now.getTime() / 1000 - t) > SIGNATURE_TOLERANCE_SECONDS)
    return "timestamp outside tolerance";
  const expected = createHmac("sha256", secretValue).update(`${t}.${rawBody}`).digest();
  const ok = v1.some((sig) => {
    const got = Buffer.from(sig, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  return ok ? null : "signature mismatch";
}

/** Build a Stripe-Signature header (used by tests' fake signer; Stripe's own format). */
export function signStripePayload(
  rawBody: string,
  secretValue: string,
  at: Date = new Date(),
): string {
  const t = Math.floor(at.getTime() / 1000);
  const sig = createHmac("sha256", secretValue).update(`${t}.${rawBody}`).digest("hex");
  return `t=${t},v1=${sig}`;
}
