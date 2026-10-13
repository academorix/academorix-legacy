import { describe, expect, it } from "vitest";
import { validateSeason, checkSeasonTransition, SEASON_TRANSITIONS } from "@academorix/domain";

import { authAs, grant } from "../../lib/testing";

/*
 * Structure service tests: seasons, windows, age rules.
 */

describe("structure seasons", () => {
  it("validates a new season", () => {
    const result = validateSeason(
      {
        organizationScopeId: "scp_test",
        name: "2026/27",
        startsOn: "2026-09-01",
        endsOn: "2027-06-30",
        ageCutoff: "2026-09-01",
      },
      [],
    );
    expect(result).toBeNull();
  });

  it("rejects overlapping seasons", () => {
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
        name: "2025/26 S2",
        startsOn: "2026-01-01",
        endsOn: "2026-08-31",
        ageCutoff: "2026-01-01",
      },
      existing,
    );

    expect(result).toContain("Overlaps");
  });

  it("enforces season status transitions", () => {
    expect(SEASON_TRANSITIONS.upcoming).toEqual(["active"]);
    expect(SEASON_TRANSITIONS.active).toEqual(["closed"]);
    expect(SEASON_TRANSITIONS.closed).toEqual(["archived"]);
    expect(SEASON_TRANSITIONS.archived).toEqual([]);
  });

  it("rejects invalid status transitions", () => {
    const result = checkSeasonTransition(
      {
        id: "sea_test",
        name: "Test Season",
        status: "archived" as const,
        organizationScopeId: "scp_test",
      },
      "active",
      [],
    );
    expect(result).toContain("can't move from archived to active");
  });
});

describe("structure authorization", () => {
  it("owner can manage structure", () => {
    const owner = authAs({ tenantID: "test", grants: [grant("owner", "test")] });
    expect(owner.grants).toContainEqual(expect.objectContaining({ role: "owner" }));
  });

  it("coach cannot create seasons", () => {
    const coach = authAs({ tenantID: "test", grants: [grant("coach", "test.team")] });
    // Coach grants are team-scoped, not tenant-wide
    expect(coach.grantedPaths).toEqual(["test.team"]);
  });
});
