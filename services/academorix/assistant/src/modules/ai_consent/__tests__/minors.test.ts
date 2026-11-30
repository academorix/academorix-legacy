import { describe, expect, it } from "vitest";

import { isMinorAthlete } from "../functions/minors-rule.function";

describe("athletes under 18 get no AI (DPIA C10)", () => {
  it("refuses an athlete record under 18, allows 18 and over and callers with no athlete record", () => {
    expect(isMinorAthlete(9)).toBe(true);
    expect(isMinorAthlete(17)).toBe(true);
    expect(isMinorAthlete(18)).toBe(false);
    expect(isMinorAthlete(34)).toBe(false);
    expect(isMinorAthlete(null)).toBe(false); // staff and guardians have no athlete record
  });

  it("an age that can't be read is not adult (fails closed, review F12)", () => {
    expect(isMinorAthlete(Number.NaN)).toBe(true);
    expect(isMinorAthlete(Number.parseInt("not a date", 10))).toBe(true);
  });
});
