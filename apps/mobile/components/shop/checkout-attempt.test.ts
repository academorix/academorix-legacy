import { describe, expect, it } from "vitest";

import { FIRST_CHECKOUT_ATTEMPT, afterOutcome, attemptFor, checkoutBody } from "./checkout-attempt";

const line = { productId: "prd_1", variant: "M", athleteId: null, quantity: 1 };
let n = 0;
const fresh = () => `key-${++n}`;

describe("checkout attempt", () => {
  it("the first press gets a fresh key", () => {
    const a = attemptFor(FIRST_CHECKOUT_ATTEMPT, checkoutBody([line]), fresh);
    expect(a.key).toMatch(/^key-/);
    expect(a.reusable).toBe(false);
  });

  it("keeps the key for the same items when the server did not answer", () => {
    const body = checkoutBody([line]);
    const first = attemptFor(FIRST_CHECKOUT_ATTEMPT, body, fresh);
    const again = attemptFor(afterOutcome(first, "unknown"), body, fresh);
    expect(again.key).toBe(first.key);
  });

  it("a change to the items is a new request", () => {
    const first = attemptFor(FIRST_CHECKOUT_ATTEMPT, checkoutBody([line]), fresh);
    const changed = attemptFor(
      afterOutcome(first, "unknown"),
      checkoutBody([{ ...line, quantity: 2 }]),
      fresh,
    );
    expect(changed.key).not.toBe(first.key);
  });

  it("a final answer makes the next press a new request", () => {
    const body = checkoutBody([line]);
    const first = attemptFor(FIRST_CHECKOUT_ATTEMPT, body, fresh);
    expect(attemptFor(afterOutcome(first, "refused"), body, fresh).key).not.toBe(first.key);
    expect(attemptFor(afterOutcome(first, "placed"), body, fresh).key).not.toBe(first.key);
  });
});
