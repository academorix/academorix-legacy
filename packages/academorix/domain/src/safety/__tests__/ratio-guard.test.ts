import { describe, expect, it } from "vitest";

import type { Id } from "../../core/ids";
import { ratioCheck } from "../../scheduling/conflicts";
import { DEFAULT_RATIO_RULES, safetyRatioGuard, type RatioRule } from "../ratio";

const team = "tea_u8" as Id<"team">;

describe("safetyRatioGuard (safety RatioRule → scheduling RatioGuard)", () => {
  it("uses the team's age group when only a count is known (U8 = two-adult rule)", () => {
    const guard = safetyRatioGuard({ rules: () => DEFAULT_RATIO_RULES, ageGroupOf: () => "U8" });
    // 6 under-8s need 2 staff (minStaff 2) even though 1:8 would allow one.
    expect(guard.evaluate({ teamId: team, athleteCount: 6, coachCount: 1 })).toMatchObject({
      severity: "warn",
      message: expect.stringMatching(/Below ratio \(Under 8, 1:8, at least 2 staff\)/),
    });
    expect(guard.evaluate({ teamId: team, athleteCount: 6, coachCount: 2 })).toBeNull();
  });

  it("applies the youngest athlete's rule when birth dates are known", () => {
    const guard = safetyRatioGuard({
      rules: () => DEFAULT_RATIO_RULES,
      ageGroupOf: () => null, // would be the open 1:16 rule
      athletesOf: () => [
        { dateOfBirth: "2020-01-01" },
        ...Array.from({ length: 9 }, () => ({ dateOfBirth: "2012-01-01" })),
      ],
    });
    expect(guard.evaluate({ teamId: team, athleteCount: 10, coachCount: 1 })?.severity).toBe(
      "warn",
    );
  });

  it("blocks a session with athletes and no coach, ignores an empty one", () => {
    const guard = safetyRatioGuard({ rules: () => DEFAULT_RATIO_RULES, ageGroupOf: () => "U14" });
    expect(guard.evaluate({ teamId: team, athleteCount: 3, coachCount: 0 })?.severity).toBe(
      "block",
    );
    expect(guard.evaluate({ teamId: team, athleteCount: 0, coachCount: 0 })).toBeNull();
  });

  it("reads the rules on every check, so a settings save applies immediately", () => {
    let rules: readonly RatioRule[] = DEFAULT_RATIO_RULES;
    const guard = safetyRatioGuard({ rules: () => rules, ageGroupOf: () => "U14" });
    expect(guard.evaluate({ teamId: team, athleteCount: 12, coachCount: 1 })).toBeNull();
    rules = [
      { id: "rto_all", label: "Everyone", underAge: null, athletesPerStaff: 6, minStaff: 1 },
    ];
    expect(guard.evaluate({ teamId: team, athleteCount: 12, coachCount: 1 })?.severity).toBe(
      "warn",
    );
  });

  it("plugs into scheduling as a ratio conflict check", () => {
    const check = ratioCheck(
      safetyRatioGuard({ rules: () => DEFAULT_RATIO_RULES, ageGroupOf: () => "U8" }),
    );
    const out = check(
      { teamId: team, coachStaffIds: [] } as never,
      { rosters: { [team]: ["a", "b"] } } as never,
    );
    expect(out).toMatchObject({ kind: "ratio", severity: "block" });
  });
});
