/*
 * The request key of a check-out attempt (C-shop-orders). The server answers a repeated key with the
 * first answer and refuses a repeated key with a different body, so (the same rules as the pay
 * sheet's `lib/pay-attempt.ts`):
 *
 *   - the key belongs to one body (the items, sizes, children and quantities): any change is a new key;
 *   - it is kept only when the same request may be sent again as is: the server did not answer
 *     (no connection, a timeout), so the first request may or may not have placed the order;
 *   - every final answer (placed, or refused by the server) makes the next press a new request.
 *
 * Pure (no React): `checkout-attempt.test.ts` pins the rules.
 */

export interface CheckoutAttempt {
  key: string;
  /** The body the key was used for; null before the first press. */
  body: string | null;
  /** The same request may be sent again with this key. */
  reusable: boolean;
}

export type CheckoutOutcome = "placed" | "refused" | "unknown";

export const FIRST_CHECKOUT_ATTEMPT: CheckoutAttempt = { key: "", body: null, reusable: false };

/** What identifies a request: the lines in order (product, size, child, how many). */
export function checkoutBody(
  lines: readonly {
    productId: string | null;
    variant?: string | null | undefined;
    athleteId?: string | null | undefined;
    quantity: number;
  }[],
): string {
  return JSON.stringify(
    lines.map((l) => [l.productId, l.variant ?? null, l.athleteId ?? null, l.quantity]),
  );
}

/** The attempt for this press: the last one again only when it may be repeated unchanged. */
export function attemptFor(
  last: CheckoutAttempt,
  body: string,
  freshKey: () => string,
): CheckoutAttempt {
  if (last.reusable && last.body === body && last.key) return last;
  return { key: freshKey(), body, reusable: false };
}

/** After the answer: only "the server did not answer" keeps the key for the same body. */
export function afterOutcome(a: CheckoutAttempt, outcome: CheckoutOutcome): CheckoutAttempt {
  return { ...a, reusable: outcome === "unknown" };
}
