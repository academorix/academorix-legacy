import { describe, expect, it } from "vitest";

import { academyRootOf, holdsAsStaff, ownNodeOf, requireOnNode } from "../authz";
import { authAs, grant } from "../testing";

/*
 * `holdsAsStaff` (ACA-2202): "may this person hold the permission as staff at all", used where
 * the server's own relation (a coach ASSIGNED to a session) stands in for the team. A coach's
 * own-teams grant and an unconditional grant count; a family hold (own-children) never does, and
 * owner / admin never reach a restricted key through "*".
 */

const TENANT = "ten_authz_unit";
const ROOT = "/academy";
const TEAM = "/academy/downtown/u10";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("holdsAsStaff", () => {
  it("a coach (own-teams grant) holds medical.card.read and attendance.take as staff", () => {
    const coach = as("coach", TEAM);
    expect(holdsAsStaff(coach, "medical.card.read")).toBe(true);
    expect(holdsAsStaff(coach, "attendance.take")).toBe(true);
  });

  it("a guardian's own-children grant does not count", () => {
    const guardian = as("guardian", ROOT);
    expect(holdsAsStaff(guardian, "medical.card.read")).toBe(false);
  });

  it("owner and admin never hold the restricted medical.card.read (not reached by '*')", () => {
    expect(holdsAsStaff(as("owner", ROOT), "medical.card.read")).toBe(false);
    expect(holdsAsStaff(as("admin", ROOT), "medical.card.read")).toBe(false);
    // "*" still gives them the unrestricted session permission.
    expect(holdsAsStaff(as("owner", ROOT), "attendance.take")).toBe(true);
  });

  it("medical staff (unconditional grant) hold medical.card.read", () => {
    expect(holdsAsStaff(as("medical", ROOT), "medical.card.read")).toBe(true);
  });

  it("a front-desk grant holds neither medical.card.read nor attendance.take", () => {
    const desk = as("front_desk", ROOT);
    expect(holdsAsStaff(desk, "medical.card.read")).toBe(false);
    expect(holdsAsStaff(desk, "attendance.take")).toBe(false);
  });

  it("no grants, nothing", () => {
    expect(holdsAsStaff(authAs({ tenantID: TENANT }), "medical.card.read")).toBe(false);
  });
});

/*
 * The record-node helpers (ACA-2649, CTO 28 Nov): a grant on one branch never decides a write
 * about another branch's record. A record with no node of its own is the academy root's; a
 * member's own record sits on their own grant's node.
 */
describe("record-node helpers", () => {
  const ROOT_L = "acad";
  const NORTH = "acad.north";
  const SOUTH = "acad.south";
  const notFound = () => new Error("not found");

  it("academyRootOf: the first label of the caller's grants; '' without one", () => {
    expect(academyRootOf(as("branch_manager", `${NORTH}.u10`))).toBe(ROOT_L);
    expect(academyRootOf(as("owner", ROOT_L))).toBe(ROOT_L);
    expect(academyRootOf(authAs({ tenantID: TENANT }))).toBe("");
  });

  it("requireOnNode: a North grant passes on North's records and is not_found on South's", () => {
    const manager = as("branch_manager", NORTH);
    expect(() =>
      requireOnNode(manager, "workforce.manage", `${NORTH}.pitch`, notFound),
    ).not.toThrow();
    expect(() => requireOnNode(manager, "workforce.manage", SOUTH, notFound)).toThrow("not found");
    // The academy's own records (no node of their own) sit on the root: a branch grant is refused.
    expect(() => requireOnNode(manager, "workforce.manage", ROOT_L, notFound)).toThrow("not found");
    expect(() =>
      requireOnNode(as("owner", ROOT_L), "workforce.manage", SOUTH, notFound),
    ).not.toThrow();
    // A branch admin holds everything on its branch, nothing on the academy root.
    expect(() =>
      requireOnNode(
        as("admin", NORTH),
        "settings.tenant.edit",
        academyRootOf(as("admin", NORTH)),
        notFound,
      ),
    ).toThrow("not found");
  });

  it("requireOnNode: an empty node (no grant, no root) holds nothing", () => {
    expect(() => requireOnNode(as("owner", ROOT_L), "workforce.manage", "", notFound)).toThrow();
  });

  it("ownNodeOf: the widest of the caller's own grants carrying the permission; '' when none does", () => {
    const two = authAs({
      tenantID: TENANT,
      grants: [grant("coach", `${NORTH}.u10`), grant("branch_manager", NORTH)],
    });
    expect(ownNodeOf(two, "workforce.self")).toBe(NORTH);
    expect(ownNodeOf(as("guardian", ROOT_L), "workforce.self")).toBe("");
  });
});
