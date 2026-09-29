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
 * With no StripeSecretKey in local / test, a fake provider answers (deterministic pi_fake_… ids)
 * so `encore run` and `encore test` need no key; elsewhere card payments are refused.
 */

const stripeSecretKey = secret("StripeSecretKey");
const stripeWebhookSecret = secret("StripeWebhookSecret");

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
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<CreatedIntent>;
  refund(p: {
    paymentIntentRef: string;
    amountMinor: number;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<{ id: string; status: string }>;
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

function stripeProvider(key: string): PaymentProvider {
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
