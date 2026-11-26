import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Stripe webhook signatures (Stripe-Signature `t=…,v1=…`, HMAC-SHA256 over `${t}.${rawBody}`,
 * 5-minute tolerance, constant-time compare). Shared by every endpoint Stripe calls: commerce
 * (payments, Connect) and tenancy (the platform's own subscription billing).
 */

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
