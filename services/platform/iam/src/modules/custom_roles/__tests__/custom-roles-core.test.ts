import { ACADEMORIX_PERMISSIONS } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { authorityOnlyIn, expandCustom, validateGrant } from "../../grants/services/grants.service";
import {
  allowedInCustomRole,
  customRoleKey,
  expandGroups,
  isCustomRole,
  validateCustomRole,
} from "../functions/custom-roles-core.function";

const everyGroup = Object.fromEntries(
  ACADEMORIX_PERMISSIONS.groups()
    .map((g) =>
      g.group
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, ""),
    )
    .map((id) => [id, "full"]),
);

describe("custom roles: expansion", () => {
  it("never contains a restricted permission, even with every group at Full", () => {
    const perms = expandGroups(everyGroup);
    expect(perms.length).toBeGreaterThan(0);
    for (const p of perms)
      expect(ACADEMORIX_PERMISSIONS.info(p as never).restricted, p).toBeFalsy();
    for (const p of ["audit.reveal_pii", "audit.reveal_special", "messages.oversee"])
      expect(perms).not.toContain(p);
  });

  it("never contains iam.grants.manage", () => {
    expect(expandGroups(everyGroup)).not.toContain("iam.grants.manage");
    expect(allowedInCustomRole("iam.grants.manage")).toBe(false);
    // Oversight's keys are an authority's, never an academy's (ACA-878).
    expect(allowedInCustomRole("oversight.answers.permit")).toBe(false);
    expect(allowedInCustomRole("oversight.answers.settings")).toBe(false);
  });

  it("never contains staff.security.reset, which only owners and admins hold (ACA-2767)", () => {
    expect(expandGroups(everyGroup)).not.toContain("staff.security.reset");
    expect(expandGroups({ staff: "full" })).not.toContain("staff.security.reset");
    expect(allowedInCustomRole("staff.security.reset")).toBe(false);
  });

  it("never contains staff.email.propose, which only owners and admins hold (ACA-2771)", () => {
    expect(expandGroups(everyGroup)).not.toContain("staff.email.propose");
    expect(expandGroups({ staff: "full" })).not.toContain("staff.email.propose");
    expect(allowedInCustomRole("staff.email.propose")).toBe(false);
  });

  it("refuses staff.security.reset as a grant of its own (ACA-2767)", () => {
    const direct = {
      id: "grt_direct",
      subjectUserId: "usr_x",
      role: null,
      permission: "staff.security.reset",
      scopeId: "sco_root",
      scopePath: "root",
      conditions: [],
      startsAt: null,
      expiresAt: null,
      note: null,
      status: "active",
      createdAt: "2026-11-29T00:00:00.000Z",
      revokedAt: null,
    };
    expect(validateGrant(direct)).toEqual([
      "This permission comes only with the owner or admin role",
    ]);
    expect(validateGrant({ ...direct, permission: "staff.photos.review" })).toEqual([]);
    // ACA-2771: the address proposal is role-only too.
    expect(validateGrant({ ...direct, permission: "staff.email.propose" })).toEqual([
      "This permission comes only with the owner or admin role",
    ]);
  });

  it("Read keeps only view / read permissions", () => {
    const perms = expandGroups({ users_access: "read" });
    expect(perms).toContain("iam.grants.view");
    expect(perms.every((p) => /\.(view|read)$/.test(p))).toBe(true);
  });
});

describe("custom roles: validation", () => {
  it("refuses a short name, an unknown group and an empty role", () => {
    expect(validateCustomRole({ name: "x", groups: { users_access: "read" } })[0]).toMatch(/Name/);
    expect(validateCustomRole({ name: "Desk", groups: { nope: "full" } })[0]).toMatch(/unknown/);
    expect(validateCustomRole({ name: "Desk", groups: {} })[0]).toMatch(/at least one/);
    expect(validateCustomRole({ name: "Desk", groups: { users_access: "read" } })).toEqual([]);
  });
});

describe("custom roles: resolution", () => {
  const g = {
    id: "grt_1",
    role: customRoleKey("rol_abc"),
    permission: null,
    scopePath: "a.b",
    conditions: [],
    startsAt: null,
    expiresAt: "2030-01-01T00:00:00.000Z",
  };
  it("expands to plain permission grants on the same scope and dates", () => {
    const out = expandCustom(g, new Map([["rol_abc", ["iam.grants.view"]]]));
    expect(out).toEqual([
      {
        id: "grt_1:iam.grants.view",
        role: null,
        permission: "iam.grants.view",
        scopePath: "a.b",
        conditions: [],
        startsAt: null,
        expiresAt: g.expiresAt,
      },
    ]);
  });
  it("a missing role resolves to nothing; built-in roles pass through", () => {
    expect(expandCustom(g, new Map())).toEqual([]);
    const builtIn = { ...g, role: "coach" };
    expect(expandCustom(builtIn, new Map())).toEqual([builtIn]);
    expect(isCustomRole("coach")).toBe(false);
  });
});

describe("authority-only keys in an academy grant (ACA-878)", () => {
  const draft = (over: { role?: string | null; permission?: string | null }) => ({
    id: "grt_x",
    subjectUserId: "usr_x",
    role: over.role ?? null,
    permission: over.permission ?? null,
    scopePath: "root",
    conditions: [],
    startsAt: null,
    expiresAt: null,
  });

  it("names an answer key given directly, and nothing for an academy role", () => {
    for (const permission of ["oversight.answers.permit", "oversight.answers.settings"])
      expect(authorityOnlyIn(draft({ permission })), permission).toEqual([permission]);
    for (const role of ["owner", "admin", "branch_manager", "coach", "dsl", "custom:crl_x"])
      expect(authorityOnlyIn(draft({ role })), role).toEqual([]);
    expect(authorityOnlyIn(draft({ permission: "athletes.view" }))).toEqual([]);
  });
});
