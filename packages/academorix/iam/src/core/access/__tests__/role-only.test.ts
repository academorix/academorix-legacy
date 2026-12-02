import { describe, expect, it } from "vitest";

import {
  academorixIam,
  apiKeyCeiling,
  apiKeyGrants,
  isRoleOnlyPermission,
  keyAllows,
  resolvePermissions,
  ROLE_ONLY_HOLDERS,
  ROLE_ONLY_PERMISSIONS,
  type AcademorixGrant,
  type AcademorixRole,
} from "../academy";

/*
 * ACA-2767: `staff.security.reset` (and ACA-2771: `staff.email.propose`) is held only through the
 * owner and admin roles. No other built-in
 * role names it, an API key never reaches it whatever its groups, and it stays in the catalogue so the
 * owner / admin check reads it like any other permission.
 */

const at = (role: AcademorixRole, scopePath = "root"): AcademorixGrant => ({
  id: `g-${role}`,
  subjectId: "u1",
  role,
  scopePath,
});

describe("role-only permissions", () => {
  it("lists staff.security.reset and staff.email.propose, real catalogue keys, and nothing unknown", () => {
    expect(ROLE_ONLY_PERMISSIONS).toEqual(["staff.security.reset", "staff.email.propose"]);
    expect(isRoleOnlyPermission("staff.email.propose")).toBe(true);
    for (const p of ROLE_ONLY_PERMISSIONS) expect(academorixIam.permissions.has(p)).toBe(true);
    expect(isRoleOnlyPermission("staff.security.reset")).toBe(true);
    expect(isRoleOnlyPermission("staff.photos.review")).toBe(false);
    expect(isRoleOnlyPermission("staff.security")).toBe(false);
  });

  it("is held by the owner and admin roles only, never conditionally by anyone else", () => {
    for (const p of ROLE_ONLY_PERMISSIONS) {
      expect(academorixIam.rolesWith(p, { includeConditional: true })).toEqual([
        ...ROLE_ONLY_HOLDERS,
      ]);
      expect(resolvePermissions([at("owner")], "root").has(p)).toBe(true);
      expect(resolvePermissions([at("admin")], "root").has(p)).toBe(true);
      const others: AcademorixRole[] = [
        "branch_manager",
        "front_desk",
        "finance",
        "coach",
        "head_coach",
        "medical",
        "dsl",
        "viewer",
        "guardian",
        "athlete",
      ];
      for (const role of others) expect(resolvePermissions([at(role)], "root").has(p)).toBe(false);
    }
  });

  it("a branch-scoped admin holds it on the branch, not over the whole academy", () => {
    const branch = at("admin", "root.dubai");
    expect(resolvePermissions([branch], "root").has("staff.security.reset")).toBe(false);
    expect(resolvePermissions([branch], "root").has("staff.email.propose")).toBe(false);
    expect(resolvePermissions([branch], "root.dubai").has("staff.security.reset")).toBe(true);
  });

  it("never reaches an API key, even a full Staff key made by an owner", () => {
    expect(keyAllows("staff.security.reset", { staff: "full" })).toBe(false);
    expect(keyAllows("staff.email.propose", { staff: "full" })).toBe(false);
    expect(keyAllows("staff.photos.review", { staff: "full" })).toBe(true);
    const keyed = apiKeyGrants([at("owner")], { scopePath: null, permissions: { staff: "full" } });
    expect(keyed.some((g) => g.permission === "staff.security.reset")).toBe(false);
    expect(keyed.some((g) => g.permission === "staff.email.propose")).toBe(false);
    expect(keyed.some((g) => g.permission === "staff.photos.review")).toBe(true);
    // The ceiling still offers the Staff group for its other permissions.
    expect(apiKeyCeiling([at("owner")], null).staff).toBe("full");
  });
});
