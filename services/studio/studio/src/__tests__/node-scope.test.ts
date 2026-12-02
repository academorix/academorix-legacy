import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import {
  canEditItem,
  isAcademyEditor,
  requireStaff,
} from "../modules/boards/services/shared.service";

/*
 * Studio writes on the record's own node (ACA-2649, CTO 28 Nov). The academy's library (drills,
 * curricula, edits to anyone's formation or prop) is the academy root's: a grant on one branch,
 * even an admin's, never edits it. A personal item sits on its owner's own node; a team item on
 * the team's.
 */

const TENANT = "ten_st_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("studio node checks", () => {
  it("the academy library is edited on the academy root only", () => {
    expect(isAcademyEditor(as("admin", ROOT))).toBe(true);
    expect(isAcademyEditor(as("admin", NORTH))).toBe(false);
    expect(isAcademyEditor(as("branch_manager", NORTH))).toBe(false);
  });

  it("the door holds studio.use on the caller's own node", () => {
    expect(() => requireStaff(as("branch_manager", NORTH))).not.toThrow();
    expect(() => requireStaff(as("guardian", ROOT))).toThrow();
  });

  it("a North manager edits North's team items, not South's", () => {
    const north = as("admin", NORTH);
    const item = (path: string) => ({
      teamId: "tem_x",
      scopePath: `${path}.u10`,
      ownerUserId: "usr_o",
    });
    expect(canEditItem(north, item(NORTH))).toBe(true);
    expect(canEditItem(north, item(SOUTH))).toBe(false);
  });
});
