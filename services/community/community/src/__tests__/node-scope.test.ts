import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import { inAudience, memberNode, requireMember } from "../modules/access/services/context.service";

/*
 * Community writes on the item's own node (ACA-2649, CTO 28 Nov). The door admits a member on a
 * grant anywhere; every write about a post, a comment or a live session then checks the item's
 * node (`memberTarget`, `memberPost`, `ownPost`, `setFollow`, `requestClipUpload`): a branch
 * manager on North reacts to, reports, follows and deletes only items whose audience they are in
 * (North's, the academy's own); South's are not found. A family is in its own teams' audiences.
 */

const TENANT = "ten_cm_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const caller = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)] }),
  tenantID: TENANT,
});
const viewer = (staffPaths: string[], familyPaths: string[] = []) => ({
  userId: "usr_viewer",
  staffPaths,
  familyPaths,
  childIds: [],
  selfAthleteId: null,
  blockedUserIds: new Set<string>(),
});

describe("inAudience", () => {
  const north = { a: caller("branch_manager", NORTH), viewer: viewer([NORTH]) };

  it("a North manager is in North's audiences and the academy's own", () => {
    expect(inAudience(north, NORTH)).toBe(true);
    expect(inAudience(north, `${NORTH}.u10`)).toBe(true);
    expect(inAudience(north, ROOT)).toBe(true);
  });

  it("a North manager is not in South's audience (its items are not found)", () => {
    expect(inAudience(north, SOUTH)).toBe(false);
    expect(inAudience(north, `${SOUTH}.u10`)).toBe(false);
    expect(inAudience(north, "")).toBe(false);
  });

  it("an academy-wide grant is in every audience", () => {
    const owner = { a: caller("owner", ROOT), viewer: viewer([ROOT]) };
    expect(inAudience(owner, SOUTH)).toBe(true);
  });

  it("an athlete with no grant is in the audiences their team sits inside, nowhere else", () => {
    const athlete = {
      a: { ...authAs({ tenantID: TENANT }), tenantID: TENANT },
      viewer: viewer([], [`${NORTH}.u10`]),
    };
    expect(inAudience(athlete, `${NORTH}.u10`)).toBe(true);
    expect(inAudience(athlete, NORTH)).toBe(true);
    expect(inAudience(athlete, SOUTH)).toBe(false);
  });
});

describe("a member's own records (rules, blocks) sit on their own node", () => {
  it("a North manager's node is North; a family's is their team", () => {
    expect(memberNode({ a: caller("branch_manager", NORTH), viewer: viewer([NORTH]) })).toBe(NORTH);
    const athlete = {
      a: { ...authAs({ tenantID: TENANT }), tenantID: TENANT },
      viewer: viewer([], [`${NORTH}.u10`]),
    };
    expect(memberNode(athlete)).toBe(`${NORTH}.u10`);
    expect(() => requireMember(athlete)).not.toThrow();
  });

  it("someone with no node at all is refused", () => {
    const nobody = { a: { ...authAs({ tenantID: TENANT }), tenantID: TENANT }, viewer: viewer([]) };
    expect(() => requireMember(nobody)).toThrow();
  });
});
