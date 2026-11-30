/*
 * The request key of a check-out attempt (C-shop-orders). The server answers a repeated key with the
 * first answer and refuses a repeated key with a different body, so (the same rules as the pay
 * sheet's `src/functions/pay-attempt.function.ts`):
 *
 *   - the key belongs to one body (the items, sizes, children and quantities): any change is a new key;
 *   - it is kept only when the same request may be sent again as is: the server did not answer
 *     (no connection, a timeout), so the first request may or may not have placed the order;
 *   - every final answer (placed, or refused by the server) makes the next press a new request.
 *
 * Pure (no React): `checkout-attempt.test.ts` pins the rules.
 */

import { registerRequestKeyReset } from "../../functions/request-keys.function";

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

/**
 * Did the server answer? A transport failure or a timeout surfaces as an `ApiError` with status 0 (or
 * code `unavailable`), and a 5xx may come after the order was committed: all of those are "unknown"
 * (keep the key, so a retry cannot place a second order). Only a 4xx answer is final ("refused").
 * Anything that is not shaped like an API error is unknown too. Duck-typed so it stays pure.
 */
export function outcomeOfError(e: unknown): "refused" | "unknown" {
  if (typeof e !== "object" || e === null) return "unknown";
  const { status, code } = e as { status?: unknown; code?: unknown };
  const NO_ANSWER = ["unavailable", "aborted", "deadline_exceeded", "internal", "unknown"];
  // A code that says the write may have run (a cancelled or timed-out request: Encore's `aborted` is
  // a 499, a timeout a 408) is no answer, whatever the status: checked before the status.
  if (typeof code === "string" && NO_ANSWER.includes(code)) return "unknown";
  if (typeof status === "number") {
    if (status === 408 || status === 499) return "unknown";
    return status >= 400 && status < 500 ? "refused" : "unknown";
  }
  if (typeof code === "string") return "refused";
  return "unknown";
}

/**
 * The last attempt lives here, not in a component: leaving check-out and coming back (or the screen
 * remounting) must still find the key of an order that may exist. It is reused only for the same body.
 */
export const checkoutAttemptStore: { current: CheckoutAttempt } = {
  current: FIRST_CHECKOUT_ATTEMPT,
};

// Forgotten with the rest of the person's state at sign-out (src/functions/request-keys.function.ts).
registerRequestKeyReset(() => {
  checkoutAttemptStore.current = FIRST_CHECKOUT_ATTEMPT;
});

/** After the answer: only "the server did not answer" keeps the key for the same body. */
export function afterOutcome(a: CheckoutAttempt, outcome: CheckoutOutcome): CheckoutAttempt {
  return { ...a, reusable: outcome === "unknown" };
}
