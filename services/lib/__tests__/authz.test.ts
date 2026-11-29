import { describe, expect, it } from "vitest";

import { holdsAsStaff } from "../authz";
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
