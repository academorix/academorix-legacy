import { describe, expect, it } from "vitest";

import {
  FIRST_CHECKOUT_ATTEMPT,
  afterOutcome,
  attemptFor,
  checkoutBody,
  outcomeOfError,
} from "../checkout-attempt";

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

  it("a dropped connection, a timeout and a 5xx are unknown; only a 4xx answer is final", () => {
    expect(outcomeOfError({ code: "unavailable", status: 0 })).toBe("unknown");
    expect(outcomeOfError({ code: "internal", status: 500 })).toBe("unknown");
    expect(outcomeOfError({ code: "unavailable", status: 503 })).toBe("unknown");
    expect(outcomeOfError({ code: "permission_denied", status: 403 })).toBe("refused");
    expect(outcomeOfError({ code: "invalid_argument", status: 400 })).toBe("refused");
    expect(outcomeOfError({ code: "unavailable" })).toBe("unknown");
    // A cancelled (499) or timed-out (408) request may have committed: the code and the status agree.
    expect(outcomeOfError({ code: "aborted", status: 499 })).toBe("unknown");
    expect(outcomeOfError({ code: "aborted", status: 409 })).toBe("unknown");
    expect(outcomeOfError({ status: 408 })).toBe("unknown");
    expect(outcomeOfError({ code: "permission_denied" })).toBe("refused");
    expect(outcomeOfError(new Error("boom"))).toBe("unknown");
    expect(outcomeOfError(null)).toBe("unknown");
  });
});
