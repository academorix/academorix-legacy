import { describe, expect, it } from "vitest";

import { allowedOn } from "../../../../../../platform/service-kit/relations";
import { authAs, grant } from "../../../../../../platform/service-kit/testing";

/*
 * Cheering a goal on the goal's own node (ACA-2649, CTO 28 Nov): `cheerGoal` asks `goals.view`
 * with `allowedOn` on the goal's team node (the academy root without one), as the athlete's
 * guardian (own-children). A guardian of another child is refused there.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

const goal = (athleteId: string) => ({
  type: "athlete",
  id: athleteId,
  scopePath: `${NORTH}.u10`,
  ownerIds: [athleteId],
});

describe("the goal's node", () => {
  it("the athlete's guardian may cheer; a guardian of another child may not", () => {
    const guardian = as("guardian", ROOT);
    expect(allowedOn(guardian, "goals.view", goal("ath_mine"), { childIds: ["ath_mine"] })).toBe(
      true,
    );
    expect(allowedOn(guardian, "goals.view", goal("ath_other"), { childIds: ["ath_mine"] })).toBe(
      false,
    );
  });
});
