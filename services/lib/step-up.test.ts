import { describe, expect, it } from "vitest";

import { hasFreshSecondFactor, STEP_UP_MAX_AGE_MS } from "./step-up";

describe("hasFreshSecondFactor", () => {
  const now = Date.parse("2026-10-22T10:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it("accepts a factor proved within the window", () => {
    expect(hasFreshSecondFactor({ secondFactorAt: ago(60_000) }, now)).toBe(true);
  });

  it("refuses a stale, missing, malformed or far-future factor", () => {
    expect(hasFreshSecondFactor({ secondFactorAt: ago(STEP_UP_MAX_AGE_MS + 1) }, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: null }, now)).toBe(false);
    expect(hasFreshSecondFactor({}, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: "not a date" }, now)).toBe(false);
    expect(hasFreshSecondFactor({ secondFactorAt: ago(-5 * 60_000) }, now)).toBe(false);
  });

  it("never counts inside an Impersonation Session", () => {
    const actingFor = {
      operatorUserID: "usr_x",
      operatorName: "Op",
      grantID: "sag_x",
      grantScope: "academy",
      sessionID: "ims_x",
      special: false,
      expiresAt: ago(-60_000),
    };
    expect(hasFreshSecondFactor({ secondFactorAt: ago(1_000), actingFor }, now)).toBe(false);
  });
});
