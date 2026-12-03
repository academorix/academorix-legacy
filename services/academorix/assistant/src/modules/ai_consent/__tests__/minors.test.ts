import { describe, expect, it } from "vitest";

import { holdsAthleteGrant, isMinorAthlete } from "../functions/minors-rule.function";

describe("athletes under 18 get no AI (DPIA C10)", () => {
  it("a known minor gets the minor rules", () => {
    expect(isMinorAthlete(9, true)).toBe(true);
    expect(isMinorAthlete(17, true)).toBe(true);
    expect(isMinorAthlete(17, false)).toBe(true); // a record under 18 wins whatever the grants
  });

  it("a known adult gets the adult rules", () => {
    expect(isMinorAthlete(18, true)).toBe(false);
    expect(isMinorAthlete(34, true)).toBe(false);
    expect(isMinorAthlete(34, false)).toBe(false);
  });

  it("an athlete grant with no linked record (unknown age) gets the minor rules (ACA-4051)", () => {
    expect(isMinorAthlete(null, true)).toBe(true);
  });

  it("no athlete grant and no athlete record (staff, guardians) is not an athlete", () => {
    expect(isMinorAthlete(null, false)).toBe(false);
  });

  it("an age that can't be read is not adult (fails closed, review F12)", () => {
    expect(isMinorAthlete(Number.NaN, true)).toBe(true);
    expect(isMinorAthlete(Number.NaN, false)).toBe(true);
    expect(isMinorAthlete(Number.parseInt("not a date", 10), true)).toBe(true);
  });

  it("reads the athlete grant from the server's grants only", () => {
    expect(holdsAthleteGrant([{ role: "athlete" }])).toBe(true);
    expect(holdsAthleteGrant([{ role: "guardian" }, { role: "athlete" }])).toBe(true);
    expect(holdsAthleteGrant([{ role: "coach" }, { role: "guardian" }])).toBe(false);
    expect(holdsAthleteGrant([{ role: null }, {}])).toBe(false);
    expect(holdsAthleteGrant([])).toBe(false);
    expect(holdsAthleteGrant(undefined)).toBe(false);
  });
});
