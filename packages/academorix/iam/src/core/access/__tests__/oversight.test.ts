import { AUTHORITY_ROLES } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  academorixIam,
  ACADEMORIX_PERMISSIONS,
  ACADEMORIX_ROLES,
  resolvePermissions,
} from "../academy";
import { API_KEY_GROUPS, keyAllows } from "../api-keys";
import {
  AUTHORITY_PERMISSIONS,
  AUTHORITY_ROLE_PERMISSIONS,
  authorityGrants,
  authorityKeysGained,
  authorityRolePermissions,
  isAuthorityOnlyPermission,
} from "../../permissions/oversight";
import { permissionRisk } from "../../permissions/permission-risk";

/* Oversight's authority-only keys (ACA-878, CTO rulings 29 Nov: one key per write). */

const A = "aut_0193a1b2c3d4e5f6a7b8c9d0e1f2a3b4";
const official = (role: string) => ({ userId: "usr_official", authorityId: A, role });
const PERMIT = "oversight.answers.permit";
const SETTINGS = "oversight.answers.settings";
const holds = (role: string, p: typeof PERMIT | typeof SETTINGS) =>
  resolvePermissions(authorityGrants(official(role)), null).has(p);

/**
 * The fixture the split is held to: the role lists of the two writes in `OVERSIGHT_ROUTE_ROLES` as they
 * were before ACA-878 (services/oversight/oversight/route-guards.ts at bd814cb617), and the key each
 * write asks for now (`OVERSIGHT_ROUTE_PERMISSIONS`). route-guards.test.ts holds the live route table to
 * the same fixture.
 */
const ANSWER_ROUTES = ["setAnswerMediaSettings", "permitAnswerRecording"] as const;
const PRE_878_ROUTE_ROLES: Readonly<Record<(typeof ANSWER_ROUTES)[number], readonly string[]>> = {
  setAnswerMediaSettings: ["head_of_licensing"],
  permitAnswerRecording: ["inspector"],
};
const ROUTE_KEY = {
  setAnswerMediaSettings: SETTINGS,
  permitAnswerRecording: PERMIT,
} as const satisfies Record<(typeof ANSWER_ROUTES)[number], string>;

describe("oversight's authority-only permissions", () => {
  it("both answer keys are in the catalogue: group Oversight, restricted, L4", () => {
    for (const p of [PERMIT, SETTINGS] as const) {
      const info = ACADEMORIX_PERMISSIONS.info(p);
      expect(info.group, p).toBe("Oversight");
      expect(info.restricted, p).toBe(true);
      expect(permissionRisk(p), p).toBe("L4");
      expect(AUTHORITY_PERMISSIONS).toContain(p);
    }
    expect(ACADEMORIX_PERMISSIONS.keys).not.toContain("oversight.answers.manage");
  });

  it("the role-to-key table matches the pre-ACA-878 route-role table exactly", () => {
    const expected: Record<string, string[]> = {};
    for (const route of ANSWER_ROUTES) {
      const key = ROUTE_KEY[route];
      const holders = AUTHORITY_ROLES.filter((r) => holds(r, key));
      expect(holders, route).toEqual([...PRE_878_ROUTE_ROLES[route]]);
      for (const role of PRE_878_ROUTE_ROLES[route])
        expected[role] = [...(expected[role] ?? []), key];
    }
    expect(AUTHORITY_ROLE_PERMISSIONS).toEqual(expected);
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

  it("only the head of licensing holds the settings key; only the inspector holds the permit key", () => {
    expect(holds("head_of_licensing", SETTINGS)).toBe(true);
    expect(holds("inspector", PERMIT)).toBe(true);
    // Each is refused the other's key.
    expect(holds("head_of_licensing", PERMIT)).toBe(false);
    expect(holds("inspector", SETTINGS)).toBe(false);
    for (const role of AUTHORITY_ROLES.filter(
      (r) => r !== "head_of_licensing" && r !== "inspector",
    )) {
      expect(holds(role, PERMIT), role).toBe(false);
      expect(holds(role, SETTINGS), role).toBe(false);
    }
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
    expect(authorityKeysGained("analyst", "head_of_licensing")).toEqual([SETTINGS]);
    expect(authorityKeysGained("chairman", "inspector")).toEqual([PERMIT]);
    expect(authorityKeysGained(null, "inspector")).toEqual([PERMIT]);
    // Moving between the two roles gains the other's key, so it is a raise too.
    expect(authorityKeysGained("inspector", "head_of_licensing")).toEqual([SETTINGS]);
    expect(authorityKeysGained("head_of_licensing", "inspector")).toEqual([PERMIT]);
    expect(authorityKeysGained("head_of_licensing", "analyst")).toEqual([]);
    expect(authorityKeysGained("inspector", "inspector")).toEqual([]);
    expect(authorityKeysGained("chairman", "auditor")).toEqual([]);
  });

  it("an official's grants sit on their own authority's node, one per key", () => {
    for (const [role, permission] of [
      ["inspector", PERMIT],
      ["head_of_licensing", SETTINGS],
    ] as const) {
      const grants = authorityGrants(official(role));
      expect(grants, role).toEqual([
        expect.objectContaining({ subjectId: "usr_official", permission, scopePath: A }),
      ]);
      for (const g of grants) expect(academorixIam.validateGrant(g)).toEqual([]);
    }
  });
});
