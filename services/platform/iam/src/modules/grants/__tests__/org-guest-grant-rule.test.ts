import { ACADEMORIX_PERMISSIONS, ACADEMORIX_ROLES, roleMayHave } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  academyGrantWord,
  ADMIN_RANK_PERMISSIONS,
  customRoleForbiddenToGuests,
  GUEST_FORBIDDEN_PERMISSIONS,
  guestAcademyRoleRefusal,
  guestCustomRoleEditRefusal,
  guestForbiddenAcademyGrant,
} from "../actions/org-guest-grant-rule";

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
    expect(words).toContain("apps/academorix/docs/src/internal/runbooks/ops-access.md");
    expect(guestAcademyRoleRefusal(null)).toContain("This academy's organization");
  });
});

describe("built-in roles and the forbidden permissions (auth realm r3)", () => {
  const forbidden = ACADEMORIX_PERMISSIONS.keys.filter((k) =>
    GUEST_FORBIDDEN_PERMISSIONS.includes(k),
  );

  it("every forbidden permission is a real permission", () => {
    expect(forbidden).toHaveLength(GUEST_FORBIDDEN_PERMISSIONS.length);
    expect(GUEST_FORBIDDEN_PERMISSIONS).toContain("goals.settings");
  });

  it("among built-in roles only owner and admin hold one: the others are judged by name safely", () => {
    const others = Object.keys(ACADEMORIX_ROLES).filter((r) => r !== "owner" && r !== "admin");
    expect(others.length).toBeGreaterThan(5);
    for (const p of forbidden)
      for (const role of others) expect(roleMayHave(role, p), `${role} holds ${p}`).toBe(false);
    expect(roleMayHave("admin", "goals.settings")).toBe(true);
  });

  it("notification defaults stay a branch manager's, so a guest may hold them", () => {
    expect(roleMayHave("branch_manager", "notifications.settings.edit")).toBe(true);
    expect(GUEST_FORBIDDEN_PERMISSIONS).not.toContain("notifications.settings.edit");
    expect(
      guestForbiddenAcademyGrant({ role: null, permission: "notifications.settings.edit" }),
    ).toBe(false);
  });

  it("the SMS provider credentials are a guest-forbidden permission, never a branch manager's (ACA-2676)", () => {
    expect(GUEST_FORBIDDEN_PERMISSIONS).toContain("notifications.providers.manage");
    expect(forbidden).toContain("notifications.providers.manage");
    expect(
      guestForbiddenAcademyGrant({ role: null, permission: "notifications.providers.manage" }),
    ).toBe(true);
    expect(roleMayHave("branch_manager", "notifications.providers.manage")).toBe(false);
    expect(roleMayHave("admin", "notifications.providers.manage")).toBe(true);
    expect(roleMayHave("owner", "notifications.providers.manage")).toBe(true);
    // A guest-held built-in branch manager role is judged by name and stays allowed.
    expect(guestForbiddenAcademyGrant({ role: "branch_manager", permission: null })).toBe(false);
  });

  it("a custom role carrying the SMS provider credentials is forbidden to guests (ACA-2676)", () => {
    expect(ADMIN_RANK_PERMISSIONS).toContain("notifications.providers.manage");
    expect(customRoleForbiddenToGuests(["notifications.providers.manage"])).toBe(true);
    expect(
      guestForbiddenAcademyGrant({
        role: "custom:crl_sms",
        permission: null,
        customPermissions: ["notifications.settings.edit", "notifications.providers.manage"],
      }),
    ).toBe(true);
    // Notification defaults alone stay a role a guest may hold.
    expect(
      guestForbiddenAcademyGrant({
        role: "custom:crl_defaults",
        permission: null,
        customPermissions: ["notifications.settings.edit", "notifications.deliveries.retry"],
      }),
    ).toBe(false);
  });
});

describe("editing a custom role held by guests (auth realm r3)", () => {
  it("counts the guests and names no one", () => {
    const one = guestCustomRoleEditRefusal("Elite Sports Group", 1);
    expect(one).toContain("Elite Sports Group requires single sign-on");
    expect(one).toContain("1 person holding this role is outside its verified domains");
    expect(guestCustomRoleEditRefusal(null, 3)).toContain(
      "This academy's organization requires single sign-on, and 3 people holding this role",
    );
  });

  it("an edit adding a management permission makes a narrow role forbidden to guests", () => {
    const narrow = ["attendance.view", "attendance.take"];
    expect(customRoleForbiddenToGuests(narrow)).toBe(false);
    expect(customRoleForbiddenToGuests([...narrow, "goals.settings"])).toBe(true);
    expect(customRoleForbiddenToGuests([...narrow, "settings.tenant.edit"])).toBe(true);
    expect(customRoleForbiddenToGuests([...narrow, "notifications.providers.manage"])).toBe(true);
  });
});
