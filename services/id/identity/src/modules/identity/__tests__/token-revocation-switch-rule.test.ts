import { describe, expect, it } from "vitest";

import {
  checkEnforced,
  flagReading,
  PAUSE_MS,
  pauseHolds,
  pauseOwnerIntents,
  pauseRefusal,
  pauseResumesAt,
  resumeRefusal,
  SWITCH_CACHE_MS,
  TOKEN_REVOCATION_CHECK_FLAG,
  type CheckPause,
} from "../actions/token-revocation-switch-rule";

/*
 * ACA-2919 kill switch (CTO FIG-88, 30 Nov): the pure rule. The runtime (flag and pause reads, the
 * internal endpoints) is token-revocation-switch.ts; the Ops endpoints and their trail row are
 * support/ops-revocation-check.ts (support/revocation-check-rule.test.ts).
 */

const T = Date.UTC(2026, 10, 30, 17, 0, 0);
const MIN = 60_000;

const pauseAt = (at: number): CheckPause => ({
  id: "p1",
  pausedAt: at,
  resumesAt: pauseResumesAt(at),
});

const operator = { operator: true, actingFor: false, freshFactor: true };

describe("the incident pause turns the check back on by itself", () => {
  it("holds for 60 minutes, then the check runs again (auto-revert)", () => {
    const p = pauseAt(T);
    expect(PAUSE_MS).toBe(60 * MIN);
    expect(checkEnforced({ flagOn: true, pause: p, now: T })).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: p, now: T + 59 * MIN })).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: p, now: T + 60 * MIN - 1 })).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: p, now: T + 60 * MIN })).toBe(true);
    expect(checkEnforced({ flagOn: true, pause: p, now: T + 61 * MIN })).toBe(true);
  });

  it("never holds past 60 minutes from its start, whatever its row says", () => {
    const tooLong: CheckPause = { id: "p", pausedAt: T, resumesAt: T + 24 * 60 * MIN };
    expect(pauseHolds(tooLong, T + 60 * MIN)).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: tooLong, now: T + 2 * 60 * MIN })).toBe(true);
  });

  it("an ended pause (resumes before 60 minutes) stops holding at its end", () => {
    const early: CheckPause = { id: "p", pausedAt: T, resumesAt: T + 10 * MIN };
    expect(pauseHolds(early, T + 9 * MIN)).toBe(true);
    expect(pauseHolds(early, T + 10 * MIN)).toBe(false);
  });

  it("a clock behind the pause's start, or a broken row, reads as no pause (the check on)", () => {
    expect(pauseHolds(pauseAt(T), T - 1)).toBe(false);
    expect(pauseHolds({ id: "p", pausedAt: Number.NaN, resumesAt: T }, T)).toBe(false);
    expect(pauseHolds(null, T)).toBe(false);
  });

  it("with the flag off the check never runs, paused or not", () => {
    expect(checkEnforced({ flagOn: false, pause: null, now: T })).toBe(false);
    expect(checkEnforced({ flagOn: false, pause: pauseAt(T), now: T + 61 * MIN })).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: null, now: T })).toBe(true);
  });
});

describe("who may pause the check", () => {
  it("a non-operator is refused, and so is an operator inside a support session", () => {
    expect(
      pauseRefusal({ ...operator, operator: false }, { reason: "incident 42", flagOn: true }),
    ).toBe("not_operator");
    expect(
      pauseRefusal({ ...operator, actingFor: true }, { reason: "incident 42", flagOn: true }),
    ).toBe("not_operator");
    expect(resumeRefusal({ ...operator, operator: false }, { reason: "fixed" })).toBe(
      "not_operator",
    );
  });

  it("an operator needs a fresh second factor (step-up) and a reason", () => {
    expect(
      pauseRefusal({ ...operator, freshFactor: false }, { reason: "incident 42", flagOn: true }),
    ).toBe("step_up_required");
    expect(pauseRefusal(operator, { reason: "   ", flagOn: true })).toBe("reason_required");
    expect(pauseRefusal(operator, { reason: undefined, flagOn: true })).toBe("reason_required");
    expect(resumeRefusal({ ...operator, freshFactor: false }, { reason: "fixed" })).toBe(
      "step_up_required",
    );
    expect(resumeRefusal(operator, { reason: "" })).toBe("reason_required");
  });

  it("there is nothing to pause while the flag is off; with it on, the operator may", () => {
    expect(pauseRefusal(operator, { reason: "incident 42", flagOn: false })).toBe("check_not_on");
    expect(pauseRefusal(operator, { reason: "incident 42", flagOn: true })).toBeNull();
    expect(resumeRefusal(operator, { reason: "fixed" })).toBeNull();
  });
});

describe("reading the flag fails closed", () => {
  it("the store's answer wins; unanswered keeps the last good reading; none = on", () => {
    expect(flagReading({ ok: true, on: false }, true)).toEqual({ on: false, stale: false });
    expect(flagReading({ ok: true, on: true }, null)).toEqual({ on: true, stale: false });
    expect(flagReading({ ok: false }, false)).toEqual({ on: false, stale: true });
    expect(flagReading({ ok: false }, true)).toEqual({ on: true, stale: true });
    expect(flagReading({ ok: false }, null)).toEqual({ on: true, stale: true });
  });

  it("names the catalogue flag and re-reads within 5 s", () => {
    expect(TOKEN_REVOCATION_CHECK_FLAG).toBe("identity.tokenRevocationCheck");
    expect(SWITCH_CACHE_MS).toBeLessThanOrEqual(5_000);
  });
});

describe("the owners' notice", () => {
  it("one per owner and pause, words only: no operator, no reason, no person", () => {
    const intents = pauseOwnerIntents({
      owners: ["usr_a", "usr_b", "usr_a"],
      pauseId: "p1",
      pausedAt: new Date(T).toISOString(),
    });
    expect(intents.map((i) => i.recipientUserId)).toEqual(["usr_a", "usr_b"]);
    for (const i of intents) {
      expect(i.category).toBe("account");
      expect(i.kind).toBe("access_changed");
      expect(i.dedupeKey).toBe("token-revocation-check-paused:p1");
      expect(`${i.title} ${i.body}`).toMatch(/60 minutes/);
      const words = `${i.title} ${i.body} ${(i.data as { summary: string }).summary}`;
      expect(words).not.toMatch(/reason|operator|usr_|@/i);
    }
  });
});
