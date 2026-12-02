import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { sendsAbout } from "../actions/api.action";

/*
 * Messaging writes on the athlete's own node (ACA-2649, CTO 28 Nov): a thread with a family is
 * started (and previewed) only through `messages.send` on one of their athletes' nodes, or as
 * the coach of one of their teams; `plan` answers not_found for anyone else, so a branch manager
 * on North never opens a thread with South's families. Oversight is the academy root's.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` }),
  tenantID: TENANT,
});
const athlete = (path: string) => ({
  id: "ath_x",
  firstName: "Sam",
  lastName: "Lee",
  dateOfBirth: "2015-01-01",
  age: 11,
  scopePath: path,
  photoUrl: null,
  status: "active",
  athleteUserId: null,
  guardianUserIds: ["usr_g"],
  teams: [{ teamId: "tem_u10", teamName: "U10", teamPath: `${path}.u10` }],
  medicalSharing: false,
});

describe("sendsAbout", () => {
  it("a North manager messages North's families, not South's", () => {
    const north = { a: as("branch_manager", NORTH), coachedTeamIds: [] };
    expect(sendsAbout(north, athlete(NORTH))).toBe(true);
    expect(sendsAbout(north, athlete(SOUTH))).toBe(false);
  });

  it("an academy-wide grant messages anyone's; a team's coach their team's families", () => {
    expect(sendsAbout({ a: as("owner", ROOT), coachedTeamIds: [] }, athlete(SOUTH))).toBe(true);
    expect(
      sendsAbout({ a: as("coach", `${SOUTH}.u10`), coachedTeamIds: ["tem_u10"] }, athlete(SOUTH)),
    ).toBe(true);
  });
});
