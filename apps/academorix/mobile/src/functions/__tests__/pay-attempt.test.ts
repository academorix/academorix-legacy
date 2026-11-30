import { describe, expect, it } from "vitest";

import { afterOutcome, attemptFor, FIRST_ATTEMPT, type PayBody } from "../pay-attempt.function";

const keys = () => {
  let n = 0;
  return () => `k${++n}`;
};
const body = (over: Partial<PayBody> = {}): PayBody => ({
  walletMinor: 0,
  methodId: "pm_1",
  sheet: false,
  ...over,
});

describe("pay attempt keys", () => {
  it("starts with a fresh key", () => {
    const fresh = keys();
    expect(attemptFor(FIRST_ATTEMPT, body(), fresh).key).toBe("k1");
  });

  it("keeps the key after payment_unconfirmed when nothing changed", () => {
    const fresh = keys();
    const a = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "unconfirmed");
    expect(attemptFor(a, body(), fresh).key).toBe("k1");
  });

  it("keeps the key after a cancelled sheet or bank check when nothing changed", () => {
    const fresh = keys();
    const a = afterOutcome(
      attemptFor(FIRST_ATTEMPT, body({ sheet: true, methodId: null }), fresh),
      "cancelled",
    );
    expect(attemptFor(a, body({ sheet: true, methodId: null }), fresh).key).toBe("k1");
  });

  it("a declined card makes the next press a new request", () => {
    const fresh = keys();
    const a = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "declined");
    expect(attemptFor(a, body(), fresh).key).toBe("k2");
  });

  it("a failed check or sheet makes the next press a new request", () => {
    const fresh = keys();
    const a = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "failed");
    expect(attemptFor(a, body(), fresh).key).toBe("k2");
  });

  it("any change to the wallet amount, the card or the sheet is a new key, even after a cancel", () => {
    const fresh = keys();
    const a = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "cancelled");
    expect(attemptFor(a, body({ walletMinor: 500 }), fresh).key).toBe("k2");
    const b = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "unconfirmed");
    expect(attemptFor(b, body({ methodId: "pm_2" }), fresh).key).not.toBe(b.key);
    const c = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "unconfirmed");
    expect(attemptFor(c, body({ methodId: null, sheet: true }), fresh).key).not.toBe(c.key);
  });

  it("a paid attempt never lends its key to the next payment", () => {
    const fresh = keys();
    const a = afterOutcome(attemptFor(FIRST_ATTEMPT, body(), fresh), "paid");
    expect(attemptFor(a, body(), fresh).key).toBe("k2");
  });
});
