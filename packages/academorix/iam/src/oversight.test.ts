import { AUTHORITY_ROLES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  academorixIam,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  resolvePermissions,
} from "./academy";
import { API_KEY_GROUPS, keyAllows } from "./api-keys";
import {
  AUTHORITY_PERMISSIONS,
  AUTHORITY_ROLE_PERMISSIONS,
  authorityGrants,
  authorityKeysGained,
  authorityRolePermissions,
  isAuthorityOnlyPermission,
} from "./oversight";
import { permissionRisk } from "./permission-risk";

/* Oversight's authority-only keys (ACA-878, CTO ruling 29 Nov). */

const A = "aut_0193a1b2c3d4e5f6a7b8c9d0e1f2a3b4";
const official = (role: string) => ({ userId: "usr_official", authorityId: A, role });
const holds = (role: string, p: "oversight.answers.manage") =>
  resolvePermissions(authorityGrants(official(role)), null).has(p);

describe("oversight's authority-only permissions", () => {
  it("oversight.answers.manage is in the catalogue: group Oversight, restricted, L4", () => {
    const info = ACADEMORIX_PERMISSIONS.info("oversight.answers.manage");
    expect(info.group).toBe("Oversight");
    expect(info.restricted).toBe(true);
    expect(permissionRisk("oversight.answers.manage")).toBe("L4");
    expect(AUTHORITY_PERMISSIONS).toContain("oversight.answers.manage");
  });

  it("every Oversight key is authority-only, restricted and nothing else is", () => {
    for (const p of ACADEMORIX_PERMISSIONS.keys) {
      const info = ACADEMORIX_PERMISSIONS.info(p);
      expect(isAuthorityOnlyPermission(p), p).toBe(info.group === "Oversight");
    }
    expect(AUTHORITY_PERMISSIONS.filter((p) => !ACADEMORIX_PERMISSIONS.info(p).restricted)).toEqual(
      [],
    );
  });

  it("only the head of licensing and the inspector hold oversight.answers.manage", () => {
    expect(holds("head_of_licensing", "oversight.answers.manage")).toBe(true);
    expect(holds("inspector", "oversight.answers.manage")).toBe(true);
    for (const role of AUTHORITY_ROLES.filter(
      (r) => r !== "head_of_licensing" && r !== "inspector",
    ))
      expect(holds(role, "oversight.answers.manage"), role).toBe(false);
  });

  it("an unknown role, an academy role or an empty role holds nothing", () => {
    for (const role of ["owner", "admin", "mayor", "", "toString", "__proto__"]) {
      expect(authorityRolePermissions(role), role).toEqual([]);
      expect(authorityGrants(official(role)), role).toEqual([]);
    }
  });

  it("the bundles name only authority roles and authority-only keys", () => {
    for (const [role, bundle] of Object.entries(AUTHORITY_ROLE_PERMISSIONS)) {
      expect(
        AUTHORITY_ROLES.some((r) => r === role),
        role,
      ).toBe(true);
      for (const p of bundle ?? []) expect(isAuthorityOnlyPermission(p), p).toBe(true);
    }
  });

  it("no academy role reaches an authority-only key, owner and admin included", () => {
    for (const def of Object.values(ACADEMORIX_ROLES)) {
      const role = def.key;
      const r = resolvePermissions([{ id: "g", subjectId: "u", scopePath: "root", role }], null);
      for (const p of AUTHORITY_PERMISSIONS) {
        expect(def.grants.has(p), `${role} ${p}`).toBe(false);
        expect(r.has(p), `${role} ${p}`).toBe(false);
        expect(r.conditional.has(p), `${role} ${p}`).toBe(false);
      }
    }
    for (const p of AUTHORITY_PERMISSIONS) expect(academorixIam.rolesWith(p)).toEqual([]);
  });

  it("an API key can never carry one: no Oversight group, and keyAllows refuses", () => {
    expect(API_KEY_GROUPS.map((g) => g.label)).not.toContain("Oversight");
    for (const p of AUTHORITY_PERMISSIONS) {
      expect(keyAllows(p, { oversight: "full" })).toBe(false);
    }
  });

  it("names the keys a role change would add (rank-bounded self-change)", () => {
    expect(authorityKeysGained("analyst", "head_of_licensing")).toEqual([
      "oversight.answers.manage",
    ]);
    expect(authorityKeysGained("chairman", "inspector")).toEqual(["oversight.answers.manage"]);
    expect(authorityKeysGained(null, "inspector")).toEqual(["oversight.answers.manage"]);
    expect(authorityKeysGained("inspector", "head_of_licensing")).toEqual([]);
    expect(authorityKeysGained("head_of_licensing", "analyst")).toEqual([]);
    expect(authorityKeysGained("chairman", "auditor")).toEqual([]);
  });

  it("an official's grants sit on their own authority's node, one per key", () => {
    const grants = authorityGrants(official("inspector"));
    expect(grants).toEqual([
      expect.objectContaining({
        subjectId: "usr_official",
        permission: "oversight.answers.manage",
        scopePath: A,
      }),
    ]);
    for (const g of grants) expect(academorixIam.validateGrant(g)).toEqual([]);
  });
});
