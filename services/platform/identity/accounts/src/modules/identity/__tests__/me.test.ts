import { describe, expect, it } from "vitest";
import { accounts as identity, tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { consoleRoleOf, domainRole, meConsoleRole, staffPersona } from "../actions/me.action";

describe("GET /identity/me", () => {
  it("returns the user, memberships with academy summaries, the active tenant, personas, grants and console role", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "Me group",
      slug: testSlug("me"),
      name: "Me academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const before = Date.now();
    const u = await identity.createUser({
      email: `${testSlug("me")}@example.test`,
      name: "Hessa Desk",
      password: null,
      givenName: "Hessa",
      familyName: "Desk",
    });
    await identity.addMembership({ userId: u.userId, tenantId: t.tenantId, personas: ["family"] });
    const a = authAs({
      tenantID: t.tenantId,
      userID: u.userId,
      name: "Hessa Desk",
      grants: [
        grant("front_desk", t.rootPath),
        grant("guardian", t.rootPath),
        grant("dsl", t.rootPath),
      ],
    });
    const me = await identity.me({ authData: a });
    expect(me.user).toMatchObject({ id: u.userId, firstName: "Hessa", lastName: "Desk" });
    expect(me.user.email).toMatch(/@example\.test$/);
    // ACA-2229: when the account was made, so the apps keep a brand-new account's first
    // screens quiet (no "What's new" for an older release, no dashboard story on day one).
    expect(me.user.createdAt).toEqual(expect.any(String));
    const created = Date.parse(me.user.createdAt ?? "");
    expect(new Date(created).toISOString()).toBe(me.user.createdAt);
    // The database clock and the test clock may differ by a little; the row is from this test.
    expect(Math.abs(created - before)).toBeLessThan(5 * 60_000);
    expect(me.activeTenantId).toBe(t.tenantId);
    expect(me.memberships).toEqual([
      {
        tenant: expect.objectContaining({ id: t.tenantId, name: "Me academy" }),
        personas: ["family"],
      },
    ]);
    // front_desk is a staff mode role: the persona is derived, the membership row stays ["family"].
    expect(me.personas).toEqual(["family", "staff"]);
    expect(me.grants.map((g) => g.role).sort()).toEqual(["front_desk", "parent_guardian"]); // dsl is iam-only
    expect(me.consoleRole).toBe("front_desk");
    expect(me.staffId).toBeNull();
    expect(me.academySuspended).toBe(false);

    // A suspended academy (row 2.41): `me` still answers, flagged, so the apps can explain.
    const suspended = await identity.me({ authData: { ...a, tenantStatus: "suspended" } });
    expect(suspended.activeTenantId).toBe(t.tenantId);
    expect(suspended.academySuspended).toBe(true);

    // No active academy yet: memberships only.
    const none = await identity.me({ authData: { ...a, tenantID: null, grants: [] } });
    expect(none.activeTenantId).toBeNull();
    expect(none.memberships).toHaveLength(1);
    expect(none.consoleRole).toBeNull();
  });

  it("maps roles the way the apps do", () => {
    expect(domainRole("guardian")).toBe("parent_guardian");
    expect(domainRole("dsl")).toBeNull();
    expect(consoleRoleOf(["coach", "finance", "owner"])).toBe("owner");
    expect(consoleRoleOf(["coach", "guardian"])).toBe("coach");
    expect(consoleRoleOf(["guardian"])).toBeNull();
  });

  it("keeps the console role while a second factor is due, and only then (BL 3.1)", () => {
    // Grants are emptied by the auth handler; the kept role name is what `me` answers.
    const due = { grants: [], factorEnrolmentDue: true, factorEnrolmentConsoleRole: "owner" };
    expect(meConsoleRole(due)).toBe("owner");
    // A guardian never has a kept role, so they stay without a console role.
    expect(meConsoleRole({ grants: [], factorEnrolmentDue: true })).toBeNull();
    expect(meConsoleRole({ grants: [{ role: "guardian" }] })).toBeNull();
    // Not due: the grants decide, and a stray kept role is ignored.
    expect(
      meConsoleRole({ grants: [{ role: "coach" }], factorEnrolmentConsoleRole: "owner" }),
    ).toBe("coach");
  });

  it("derives the staff persona from staff mode roles only (spec 054 D1, OD-10)", () => {
    for (const role of ["owner", "admin", "branch_manager", "front_desk", "finance", "medical"]) {
      expect(staffPersona([{ role }])).toBe(true);
    }
    for (const role of ["dsl", "viewer", "coach", "head_coach", "guardian", "athlete", null]) {
      expect(staffPersona([{ role }])).toBe(false);
    }
    expect(staffPersona([{ role: "dsl" }, { role: "finance" }])).toBe(true);
    expect(staffPersona([])).toBe(false);
  });

  it("gives staff who are only head coaches the coach console", () => {
    expect(consoleRoleOf(["head_coach"])).toBe("coach");
    expect(consoleRoleOf(["head_coach", "guardian"])).toBe("coach");
    // A workspace role still wins over the team-scoped one.
    expect(consoleRoleOf(["head_coach", "branch_manager"])).toBe("branch_manager");
  });
});
