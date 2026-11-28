import { describe, expect, it } from "vitest";

import {
  academyGrantWord,
  ADMIN_RANK_PERMISSIONS,
  customRoleForbiddenToGuests,
  GUEST_FORBIDDEN_PERMISSIONS,
  guestAcademyRoleRefusal,
  guestForbiddenAcademyGrant,
} from "./org-guest-grant-rule";

/*
 * CTO ruling c (org-guest-grant-rule.ts): in an academy of an organization that requires single
 * sign-on, a guest never holds the academy's owner or admin role, a custom role ranking at admin,
 * or one holding permission-, role- or settings-management permissions.
 */

describe("which academy grants a guest may not hold", () => {
  it("the academy's owner and admin roles", () => {
    expect(guestForbiddenAcademyGrant({ role: "owner", permission: null })).toBe(true);
    expect(guestForbiddenAcademyGrant({ role: "admin", permission: null })).toBe(true);
  });

  it("not a role that manages nothing of the academy's access or settings", () => {
    for (const role of ["coach", "head_coach", "front_desk", "finance", "viewer", "guardian"])
      expect(guestForbiddenAcademyGrant({ role, permission: null })).toBe(false);
  });

  it("a single management permission, and not an ordinary one", () => {
    for (const permission of GUEST_FORBIDDEN_PERMISSIONS)
      expect(guestForbiddenAcademyGrant({ role: null, permission })).toBe(true);
    expect(guestForbiddenAcademyGrant({ role: null, permission: "athletes.view" })).toBe(false);
  });

  it("a custom role holding a settings-management permission", () => {
    expect(
      guestForbiddenAcademyGrant({
        role: "custom:crl_settings",
        permission: null,
        customPermissions: ["athletes.view", "settings.tenant.edit"],
      }),
    ).toBe(true);
  });

  it("a custom role ranking at admin: every permission admin holds that a custom role may hold", () => {
    expect(ADMIN_RANK_PERMISSIONS.length).toBeGreaterThan(10);
    // Even with the settings keys taken out, holding all the rest ranks at admin.
    const rest = ADMIN_RANK_PERMISSIONS.filter((p) => !GUEST_FORBIDDEN_PERMISSIONS.includes(p));
    expect(customRoleForbiddenToGuests([...rest, ...GUEST_FORBIDDEN_PERMISSIONS])).toBe(true);
    expect(customRoleForbiddenToGuests(ADMIN_RANK_PERMISSIONS)).toBe(true);
  });

  it("not a narrow custom role", () => {
    expect(
      guestForbiddenAcademyGrant({
        role: "custom:crl_attendance",
        permission: null,
        customPermissions: ["attendance.view", "attendance.take"],
      }),
    ).toBe(false);
    expect(
      guestForbiddenAcademyGrant({
        role: "custom:crl_empty",
        permission: null,
        customPermissions: null,
      }),
    ).toBe(false);
  });

  it("nothing at all is nothing to refuse", () => {
    expect(guestForbiddenAcademyGrant({ role: null, permission: null })).toBe(false);
  });
});

describe("the grant's word and the refusal", () => {
  it("keeps the role key, or the permission with its prefix", () => {
    expect(academyGrantWord({ role: "admin", permission: null })).toBe("admin");
    expect(academyGrantWord({ role: null, permission: "iam.grants.manage" })).toBe(
      "permission:iam.grants.manage",
    );
  });

  it("names the organization and points Academorix staff to their operator identity", () => {
    const words = guestAcademyRoleRefusal("Elite Sports Group");
    expect(words).toContain("Elite Sports Group requires single sign-on");
    expect(words).toContain("operator identity");
    expect(words).toContain("docs/runbooks/ops-access.md");
    expect(guestAcademyRoleRefusal(null)).toContain("This academy's organization");
  });
});
