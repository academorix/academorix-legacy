import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import { allowedOn } from "../../../../platform/service-kit/relations";

/*
 * Video analysis writes on the fixture team's own node (ACA-2649, CTO 28 Nov): besides
 * competition's `canEnterResult`, `fixtureCoachedBy` checks `competitions.results.enter` on the
 * team's scope path (scheduling's answer), unconditionally or as the team's coach. A branch
 * manager on North reaches North's fixtures only; South's video is not found. The check it runs:
 */

const TENANT = "ten_va_node";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)] });
const team = (path: string) => ({
  type: "team",
  id: "tem_u10",
  scopePath: `${path}.u10`,
  ownerIds: ["tem_u10"],
});

describe("the fixture team's node", () => {
  it("a North manager enters results on North's team only", () => {
    const north = as("branch_manager", NORTH);
    expect(allowedOn(north, "competitions.results.enter", team(NORTH))).toBe(true);
    expect(allowedOn(north, "competitions.results.enter", team(SOUTH))).toBe(false);
  });

  it("a coach on North's U10 holds it there as the team's coach, not on South's U10", () => {
    const coach = as("coach", `${NORTH}.u10`);
    expect(allowedOn(coach, "competitions.results.enter", team(NORTH))).toBe(true);
    expect(allowedOn(coach, "competitions.results.enter", team(SOUTH))).toBe(false);
  });
});
