import { describe, expect, it } from "vitest";

import { boundedInt, operatorSessionState } from "../functions/operator-session-rule.function";

/* The operator session policy as a pure rule: maximum age, idle timeout, lock and unlock. */

const H = 3_600_000;
const M = 60_000;
const policy = { maxAgeMs: 12 * H, idleMs: 30 * M };
const now = Date.parse("2026-11-13T12:00:00Z");
const facts = (over: Partial<Parameters<typeof operatorSessionState>[0]> = {}) => ({
  createdAt: now - H,
  secondFactorAt: now - H,
  seenAt: now - M,
  lockedAt: null,
  ...over,
});

describe("operatorSessionState", () => {
  it("is active inside the maximum age with recent use", () => {
    expect(operatorSessionState(facts(), policy, now)).toBe("active");
  });

  it("expires at the maximum age whatever the activity, and a fresh factor does not revive it", () => {
    const old = facts({ createdAt: now - 12 * H - 1, seenAt: now, secondFactorAt: now });
    expect(operatorSessionState(old, policy, now)).toBe("expired");
    expect(operatorSessionState(facts({ createdAt: now - 12 * H }), policy, now)).toBe("active");
  });

  it("fails closed without a creation time", () => {
    expect(operatorSessionState(facts({ createdAt: null }), policy, now)).toBe("expired");
    expect(operatorSessionState(facts({ createdAt: Number.NaN }), policy, now)).toBe("expired");
  });

  it("goes idle after the timeout with no use and no newer factor", () => {
    const quiet = facts({ seenAt: now - 31 * M });
    expect(operatorSessionState(quiet, policy, now)).toBe("idle");
    expect(operatorSessionState(facts({ seenAt: now - 30 * M }), policy, now)).toBe("active");
  });

  it("a lost activity mark locks the session unless a factor was proved recently", () => {
    expect(operatorSessionState(facts({ seenAt: null }), policy, now)).toBe("idle");
    expect(
      operatorSessionState(facts({ seenAt: null, secondFactorAt: now - 5 * M }), policy, now),
    ).toBe("active");
  });

  it("an explicit lock holds until a factor is proved after it, even with later requests", () => {
    const locked = facts({ lockedAt: now - 2 * M, seenAt: now });
    expect(operatorSessionState(locked, policy, now)).toBe("idle");
    expect(operatorSessionState({ ...locked, secondFactorAt: now - 3 * M }, policy, now)).toBe(
      "idle",
    );
    expect(operatorSessionState({ ...locked, secondFactorAt: now - M }, policy, now)).toBe(
      "active",
    );
  });

  it("does not trust a factor stamped in the future", () => {
    const f = facts({ seenAt: null, secondFactorAt: now + 10 * M, createdAt: now - 2 * H });
    expect(operatorSessionState(f, policy, now)).toBe("idle");
  });
});

describe("boundedInt", () => {
  const b = { default: 12, min: 1, max: 24 };
  it("keeps a whole number inside the bounds and answers the default otherwise", () => {
    expect(boundedInt(8, b)).toBe(8);
    for (const bad of [0, 25, 1.5, "8", null, undefined, Number.NaN, 8760])
      expect(boundedInt(bad, b)).toBe(12);
  });
});
