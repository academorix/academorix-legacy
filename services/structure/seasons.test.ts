import { describe, expect, it } from "vitest";
import {
  validateSeason,
  validateRegistrationWindow,
  validateAgeRule,
  checkSeasonTransition,
  registrationState,
  planRollover,
  checkRollover,
  seasonGap,
  shiftAgeGroupLabel,
  parseAgeGroup,
  ageGroupFor,
  isEligible,
  defaultAgeRule,
} from "@academorix/domain";

/*
 * Season lifecycle: creation, status transitions, registration windows,
 * age rules, and rollover planning.
 */

describe("season validation", () => {
  it("accepts a valid season", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "2026/27 Season",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      [],
    );
    expect(result).toBeNull();
  });

  it("rejects empty name", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "  ",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      [],
    );
    expect(result).toBe("A season needs a name");
  });

  it("rejects name > 40 chars", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "A".repeat(41),
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      [],
    );
    expect(result).toBe("Season names are at most 40 characters");
  });

  it("rejects invalid date format", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "Test Season",
        startsOn: "2026-13-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      [],
    );
    expect(result).toContain("is not a date");
  });

  it("rejects endsOn before startsOn", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "Test Season",
        startsOn: "2027-06-30",
        endsOn: "2026-09-01",
        ageCutoff: "2026-12-31",
      },
      [],
    );
    expect(result).toBe("A season must end after it starts");
  });

  it("rejects overlapping seasons in same org", () => {
    const existing = [
      {
        name: "2025/26",
        startsOn: "2025-09-01",
        endsOn: "2026-06-30",
        status: "active" as const,
        organizationScopeId: "scp_test",
      },
    ];

    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "Spring 2026",
        startsOn: "2026-01-01",
        endsOn: "2026-08-31",
        ageCutoff: "2026-01-01",
      },
      existing,
    );

    expect(result).toContain("Overlaps");
  });

  it("allows overlapping seasons in different orgs", () => {
    const existing = [
      {
        name: "2025/26",
        startsOn: "2025-09-01",
        endsOn: "2026-06-30",
        status: "active" as const,
        organizationScopeId: "scp_other",
      },
    ];

    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "Spring 2026",
        startsOn: "2026-01-01",
        endsOn: "2026-08-31",
        ageCutoff: "2026-01-01",
      },
      existing,
    );

    expect(result).toBeNull();
  });

  it("rejects duplicate season names in same org", () => {
    const existing = [
      {
        name: "2025/26",
        startsOn: "2025-09-01",
        endsOn: "2026-06-30",
        status: "closed" as const,
        organizationScopeId: "scp_test",
      },
    ];

    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "2025/26",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-12-31",
      },
      existing,
    );

    expect(result).toContain("already exists");
  });
});

describe("season status transitions", () => {
  it("upcoming → active is valid", () => {
    expect(
      checkSeasonTransition(
        { id: "sea_1", name: "Test", status: "upcoming" as const, organizationScopeId: "scp_1" },
        "active",
        [],
      ),
    ).toBeNull();
  });

  it("active → closed is valid", () => {
    expect(
      checkSeasonTransition(
        { id: "sea_1", name: "Test", status: "active" as const, organizationScopeId: "scp_1" },
        "closed",
        [],
      ),
    ).toBeNull();
  });

  it("closed → archived is valid", () => {
    expect(
      checkSeasonTransition(
        { id: "sea_1", name: "Test", status: "closed" as const, organizationScopeId: "scp_1" },
        "archived",
        [],
      ),
    ).toBeNull();
  });

  it("rejects skipping steps", () => {
    expect(
      checkSeasonTransition(
        { id: "sea_1", name: "Test", status: "upcoming" as const, organizationScopeId: "scp_1" },
        "closed",
        [],
      ),
    ).toContain("can't move from upcoming to closed");
  });

  it("rejects going backwards", () => {
    expect(
      checkSeasonTransition(
        { id: "sea_1", name: "Test", status: "closed" as const, organizationScopeId: "scp_1" },
        "active",
        [],
      ),
    ).toContain("can't move from closed to active");
  });

  it("rejects activating when another season is active", () => {
    const existing = [
      {
        id: "sea_active",
        name: "Current",
        status: "active" as const,
        organizationScopeId: "scp_1",
      },
    ];

    const result = checkSeasonTransition(
      { id: "sea_2", name: "New", status: "upcoming" as const, organizationScopeId: "scp_1" },
      "active",
      existing,
    );

    expect(result).toContain("Current is still active");
  });

  it("allows activating in different org", () => {
    const existing = [
      {
        id: "sea_active",
        name: "Current",
        status: "active" as const,
        organizationScopeId: "scp_2",
      },
    ];

    expect(
      checkSeasonTransition(
        { id: "sea_2", name: "New", status: "upcoming" as const, organizationScopeId: "scp_1" },
        "active",
        existing,
      ),
    ).toBeNull();
  });
});

describe("registration windows", () => {
  const season = { status: "active" as const, endsOn: "2027-06-30", name: "Test Season" };

  it("accepts valid window", () => {
    const result = validateRegistrationWindow(
      {
        name: "Early Bird",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: 50,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toBeNull();
  });

  it("rejects empty name", () => {
    const result = validateRegistrationWindow(
      {
        name: "  ",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: null,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toBe("A registration window needs a name");
  });

  it("rejects window closing before opening", () => {
    const result = validateRegistrationWindow(
      {
        name: "Test",
        opensAt: "2026-10-01T00:00:00Z",
        closesAt: "2026-09-01T00:00:00Z",
        capacity: null,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toBe("A window must close after it opens");
  });

  it("rejects window past season end", () => {
    const result = validateRegistrationWindow(
      {
        name: "Test",
        opensAt: "2027-06-01T00:00:00Z",
        closesAt: "2027-07-31T23:59:59Z",
        capacity: null,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toContain("must close by the end of");
  });

  it("rejects capacity < 1", () => {
    const result = validateRegistrationWindow(
      {
        name: "Test",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: 0,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toContain("at least 1");
  });

  it("rejects capacity below registered count", () => {
    const result = validateRegistrationWindow(
      {
        name: "Test",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: 5,
        registered: 10,
        scope: { kind: "season" },
      },
      season,
    );
    expect(result).toContain("can't drop below");
  });

  it("rejects window on closed season", () => {
    const result = validateRegistrationWindow(
      {
        name: "Test",
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-31T23:59:59Z",
        capacity: null,
        scope: { kind: "season" },
      },
      { status: "closed" as const, endsOn: "2026-12-31", name: "Closed Season" },
    );
    expect(result).toContain("is closed");
  });
});

describe("registration state", () => {
  const now = new Date("2026-10-15T12:00:00Z");

  it("scheduled before opens", () => {
    const state = registrationState(
      {
        opensAt: "2026-11-01T00:00:00Z",
        closesAt: "2026-12-01T00:00:00Z",
        capacity: null,
        registered: 0,
      },
      now,
    );
    expect(state).toBe("scheduled");
  });

  it("open during window with capacity", () => {
    const state = registrationState(
      {
        opensAt: "2026-10-01T00:00:00Z",
        closesAt: "2026-11-01T00:00:00Z",
        capacity: 100,
        registered: 50,
      },
      now,
    );
    expect(state).toBe("open");
  });

  it("full when capacity reached", () => {
    const state = registrationState(
      {
        opensAt: "2026-10-01T00:00:00Z",
        closesAt: "2026-11-01T00:00:00Z",
        capacity: 50,
        registered: 50,
      },
      now,
    );
    expect(state).toBe("full");
  });

  it("closed after window", () => {
    const state = registrationState(
      {
        opensAt: "2026-09-01T00:00:00Z",
        closesAt: "2026-10-01T00:00:00Z",
        capacity: null,
        registered: 0,
      },
      now,
    );
    expect(state).toBe("closed");
  });
});

describe("age rules", () => {
  it("accepts valid age rule", () => {
    const result = validateAgeRule(
      {
        ageGroup: "U10",
        cutoff: "2026-12-31",
        minAge: 8,
        maxAge: 9,
      },
      [],
    );
    expect(result).toBeNull();
  });

  it("rejects empty age group", () => {
    const result = validateAgeRule(
      {
        ageGroup: "  ",
        cutoff: "2026-12-31",
        minAge: null,
        maxAge: 9,
      },
      [],
    );
    expect(result).toBe("An age rule needs an age group");
  });

  it("rejects maxAge < minAge", () => {
    const result = validateAgeRule(
      {
        ageGroup: "U10",
        cutoff: "2026-12-31",
        minAge: 10,
        maxAge: 8,
      },
      [],
    );
    expect(result).toContain("Minimum age can't be above the maximum");
  });

  it("rejects U10 with maxAge ≥ 10", () => {
    const result = validateAgeRule(
      {
        ageGroup: "U10",
        cutoff: "2026-12-31",
        minAge: null,
        maxAge: 10,
      },
      [],
    );
    expect(result).toContain("U10 means under 10");
  });

  it("rejects duplicate age group", () => {
    const existing = [{ id: "agr_1", ageGroup: "U10" }];
    const result = validateAgeRule(
      {
        id: "agr_2",
        ageGroup: "U10",
        cutoff: "2026-12-31",
        minAge: null,
        maxAge: 9,
      },
      existing,
    );
    expect(result).toContain("already has a rule");
  });
});

describe("age groups", () => {
  it("parses U10 → 10", () => {
    expect(parseAgeGroup("U10")).toBe(10);
  });

  it("parses u12 → 12", () => {
    expect(parseAgeGroup("u12")).toBe(12);
  });

  it("returns null for non-under-N", () => {
    expect(parseAgeGroup("Adults")).toBeNull();
    expect(parseAgeGroup("Open")).toBeNull();
  });

  it("calculates age group for DOB", () => {
    // 9 years old on 2026-12-31 → U10
    const result = ageGroupFor("2017-01-15", "2026-12-31");
    expect(result).toBe("U10");
  });

  it("checks eligibility", () => {
    const rule = { cutoff: "2026-12-31", minAge: 8, maxAge: 9 };
    // Born 2017 → 9 years old on cutoff → eligible for U10
    expect(isEligible("2017-06-15", rule)).toBe(true);
    // Born 2015 → 11 years old → ineligible
    expect(isEligible("2015-06-15", rule)).toBe(false);
  });

  it("generates default age rule", () => {
    const rule = defaultAgeRule("U10", "2026-12-31", 2);
    expect(rule).toEqual({
      ageGroup: "U10",
      cutoff: "2026-12-31",
      maxAge: 9,
      minAge: 8,
    });
  });
});

describe("rollover", () => {
  const fromSeason = { id: "sea_1", startsOn: "2025-09-01" };
  const toSeason = { id: "sea_2", startsOn: "2026-09-01", name: "2026/27" };

  it("calculates season gap", () => {
    expect(seasonGap(fromSeason, toSeason)).toBe(1);
  });

  it("shifts age group labels", () => {
    expect(shiftAgeGroupLabel("U10 Boys", 1)).toBe("U11 Boys");
    expect(shiftAgeGroupLabel("U10 Boys Blue", 2)).toBe("U12 Boys Blue");
  });

  it("rejects rollover to past season", () => {
    const result = checkRollover(
      {
        id: "sea_1",
        name: "2025/26",
        startsOn: "2025-09-01",
        organizationScopeId: "scp_1",
        status: "closed" as const,
      },
      {
        id: "sea_2",
        name: "2024/25",
        startsOn: "2024-09-01",
        organizationScopeId: "scp_1",
        status: "archived" as const,
      },
    );
    expect(result).toContain("must start in a later year");
  });

  it("rejects rollover to non-upcoming season", () => {
    const result = checkRollover(
      {
        id: "sea_1",
        name: "2025/26",
        startsOn: "2025-09-01",
        organizationScopeId: "scp_1",
        status: "closed" as const,
      },
      {
        id: "sea_2",
        name: "2026/27",
        startsOn: "2026-09-01",
        organizationScopeId: "scp_1",
        status: "active" as const,
      },
    );
    expect(result).toContain("only be rolled into an upcoming season");
  });

  it("rejects rollover across organizations", () => {
    const result = checkRollover(
      {
        id: "sea_1",
        name: "2025/26",
        startsOn: "2025-09-01",
        organizationScopeId: "scp_1",
        status: "closed" as const,
      },
      {
        id: "sea_2",
        name: "2026/27",
        startsOn: "2026-09-01",
        organizationScopeId: "scp_2",
        status: "upcoming" as const,
      },
    );
    expect(result).toContain("different organizations");
  });

  it("plans rollover teams", () => {
    const teams = [
      {
        id: "tea_1",
        name: "U10 Boys",
        sportKey: "football" as const,
        branchScopeId: "scp_branch1",
        ageGroup: "U10",
        level: "foundation" as const,
        capacity: 20,
        seasonId: "sea_1",
      },
    ];

    const plan = planRollover(teams, fromSeason, toSeason, []);

    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      action: "create",
      name: "U11 Boys",
      ageGroup: "U11",
      reason: null,
    });
  });

  it("skips teams that age out", () => {
    const teams = [
      {
        id: "tea_1",
        name: "U19 Boys",
        sportKey: "football" as const,
        branchScopeId: "scp_branch1",
        ageGroup: "U19",
        level: "advanced" as const,
        capacity: 22,
        seasonId: "sea_1",
      },
    ];

    const plan = planRollover(teams, fromSeason, toSeason, []);

    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      action: "skip",
      reason: "Ages out after U19",
    });
  });

  it("skips teams already in target", () => {
    const teams = [
      {
        id: "tea_1",
        name: "U10 Boys",
        sportKey: "football" as const,
        branchScopeId: "scp_branch1",
        ageGroup: "U10",
        level: "foundation" as const,
        capacity: 20,
        seasonId: "sea_1",
      },
    ];

    const existing = [
      { name: "U11 Boys", sportKey: "football" as const, branchScopeId: "scp_branch1" },
    ];

    const plan = planRollover(teams, fromSeason, toSeason, existing);

    expect(plan[0]).toMatchObject({
      action: "skip",
      reason: "Already in 2026/27",
    });
  });
});
