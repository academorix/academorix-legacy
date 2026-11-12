/*
 * The request key of a payment attempt on the pay sheet (review blocker 2). The server answers a
 * repeated key with the first answer, and refuses a repeated key with a different body, so:
 *
 *   - the key belongs to one body (wallet amount, saved card, new-card sheet): any change is a new key;
 *   - it is kept only when the same request may be repeated as is: the provider did not answer
 *     (`payment_unconfirmed`), or the person cancelled the card sheet / bank check;
 *   - every final answer (paid, declined, failed) makes the next press a new request.
 *
 * Pure (no React): `pay-attempt.test.ts` pins the rules.
 */

export interface PayBody {
  walletMinor: number;
  /** The saved card charged, or null (wallet only, or the new-card sheet). */
  methodId: string | null;
  /** The card part goes through the new-card sheet. */
  sheet: boolean;
}

export interface PayAttempt {
  key: string;
  /** The body the key was used for; null before the first press. */
  body: string | null;
  /** The same request may be sent again with this key. */
  reusable: boolean;
}

export type PayOutcome = "paid" | "declined" | "failed" | "cancelled" | "unconfirmed";

export const FIRST_ATTEMPT: PayAttempt = { key: "", body: null, reusable: false };

const bodyId = (b: PayBody) => JSON.stringify([b.walletMinor, b.methodId, b.sheet]);

/** The attempt for this press: the last one again only when it may be repeated unchanged. */
export function attemptFor(last: PayAttempt, body: PayBody, freshKey: () => string): PayAttempt {
  const id = bodyId(body);
  if (last.reusable && last.body === id && last.key) return last;
  return { key: freshKey(), body: id, reusable: false };
}

/** After the answer: only an unconfirmed payment or a cancel keeps the key for the same body. */
export function afterOutcome(a: PayAttempt, outcome: PayOutcome): PayAttempt {
  return { ...a, reusable: outcome === "unconfirmed" || outcome === "cancelled" };
}
