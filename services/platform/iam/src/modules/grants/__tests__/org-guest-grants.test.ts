import { toPublicId, uuidv7 } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../../service-kit/testing";
// Test-only: whether the organization requires single sign-on and its verified domains are pinned
// (both need a tested provider connection and DNS, which tenancy realms.test.ts and identity
// sso.test.ts cover), as tenancy organization-guests.test.ts does.
import { setOrgGuestDepsForTests } from "../../../../../tenancy/src/modules/tenancy/actions/org-guests";
import { devInviteCode } from "../../staff_invites/actions/invites.action";

/*
 * CTO ruling c (org-guest-grant-rule.ts, org-guest-grants.ts): in an academy of an organization that
 * requires single sign-on, a guest of that organization (an address on none of its verified
 * domains) is refused, at grant time, the academy's owner or admin role, a custom role holding a
 * settings-management permission, and a single management permission, on every grant path: a
 * direct grant, a staff invite and its acceptance. An on-domain person may hold them, and an
 * ordinary role is never checked. The sign-in read lists what such a person holds. Editing a custom
 * role a guest holds into a forbidden one is refused too (auth realm r3), and the lockout read lists
 * the academy-level holders. Neither read slices its academies (auth realm r4): more than it takes
 * is refused, so no check passes the holders it left out.
 */

async function person(label: string, domain: string) {
  const email = `${testSlug(label)}@${domain}`;
  const u = await identity.createUser({
    email,
    name: `${label} Rahman`,
    password: null,
    givenName: label,
    familyName: "Rahman",
    verified: true,
  });
  return { email, userId: u.userId };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

describe("guests in academies of an organization that requires single sign-on", () => {
  const orgDomain = `${testSlug("agd")}.test`;
  const guestDomain = `${testSlug("agg")}.test`;
  let required = true;
  let tenantId: string;
  let orgId: string;
  let rootScopeId: string;
  let owner: ReturnType<typeof authAs>;

  /** A person in the academy (a membership, as a grant needs). */
  const member = async (label: string, domain: string) => {
    const p = await person(label, domain);
    await identity.addMembership({
      userId: p.userId,
      tenantId,
      personas: [],
      requireVerified: false,
    });
    return p;
  };

  const give = (subjectUserId: string, what: { role?: string; permission?: string }) =>
    iam.createGrant(
      { idempotencyKey: idem(), subjectUserId, scopeId: rootScopeId, ...what },
      { authData: owner },
    );

  beforeAll(async () => {
    const founder = await person("agown", orgDomain);
    const created = await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy guests",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("agacad"),
      },
      { authData: authAs({ tenantID: null, userID: founder.userId, name: "agown" }) },
    );
    tenantId = created.tenantId;
    const plain = authAs({ tenantID: tenantId, userID: founder.userId, name: "agown" });
    const [org] = (await tenancy.myOrganizations({ authData: plain })).organizations;
    if (!org) throw new Error("the academy made no organization");
    orgId = org.id;
    const root = await tenancy.rootScope({ authData: plain });
    rootScopeId = root.id;
    owner = authAs({
      tenantID: tenantId,
      userID: founder.userId,
      name: "agown",
      grants: [grant("owner", root.path)],
    });
    // Room for the staff logins below (Free has one).
    await tenancy.setAcademyPlan({ plan: "pro", source: "self_serve" }, { authData: owner });
    setOrgGuestDepsForTests({
      ssoRequired: async (accountId) => required && accountId === orgId,
      verifiedDomains: async (accountId) => (accountId === orgId ? [orgDomain] : []),
    });
  });

  afterAll(() => setOrgGuestDepsForTests(null));

  it("direct grant: refuses a guest the academy's owner and admin roles", async () => {
    const guest = await member("aggrole", guestDomain);
    expect(await code(give(guest.userId, { role: "admin" }))).toBe("failed_precondition");
    expect(await code(give(guest.userId, { role: "owner" }))).toBe("failed_precondition");
  });

  it("direct grant: an ordinary role is never checked", async () => {
    const guest = await member("agcoach", guestDomain);
    expect(await code(give(guest.userId, { role: "coach" }))).toBe("ok");
  });

  it("direct grant: refuses a management permission, never an ordinary one", async () => {
    const guest = await member("agperm", guestDomain);
    expect(await code(give(guest.userId, { permission: "settings.tenant.edit" }))).toBe(
      "failed_precondition",
    );
    expect(await code(give(guest.userId, { permission: "iam.grants.manage" }))).toBe(
      "failed_precondition",
    );
    expect(await code(give(guest.userId, { permission: "athletes.view" }))).toBe("ok");
  });

  it("direct grant: refuses the SMS provider credentials, keeps notification defaults (ACA-2676)", async () => {
    const guest = await member("agsms", guestDomain);
    expect(await code(give(guest.userId, { permission: "notifications.providers.manage" }))).toBe(
      "failed_precondition",
    );
    expect(await code(give(guest.userId, { permission: "notifications.settings.edit" }))).toBe(
      "ok",
    );
    expect(await code(give(guest.userId, { role: "branch_manager" }))).toBe("ok");
    // What they hold is nothing a guest may not hold, so their sign-in is not refused for it.
    expect(
      (await iam.guestForbiddenAcademyGrants({ userId: guest.userId, tenantIds: [tenantId] }))
        .grants,
    ).toEqual([]);
    // An on-domain person may hold the credentials permission.
    const insider = await member("agsmsin", orgDomain);
    expect(await code(give(insider.userId, { permission: "notifications.providers.manage" }))).toBe(
      "ok",
    );
  });

  it("sign-in: lists the SMS provider credentials a guest was given before single sign-on (ACA-2676)", async () => {
    required = false;
    const guest = await member("agsmsold", guestDomain);
    expect(await code(give(guest.userId, { permission: "notifications.providers.manage" }))).toBe(
      "ok",
    );
    required = true;
    expect(
      (await iam.guestForbiddenAcademyGrants({ userId: guest.userId, tenantIds: [tenantId] }))
        .grants,
    ).toEqual([{ tenantId, role: "permission:notifications.providers.manage" }]);
  });

  it("custom role: one carrying the SMS provider credentials is neither granted to nor edited onto a guest (ACA-2676)", async () => {
    const keeper = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "SMS keeper", groups: { settings: "full" } },
      { authData: owner },
    );
    expect(keeper.permissions).toContain("notifications.providers.manage");
    const guest = await member("agsmsrole", guestDomain);
    expect(await code(give(guest.userId, { role: `custom:${keeper.id}` }))).toBe(
      "failed_precondition",
    );
    // A guest's narrow role can't be edited into one that carries the credentials.
    const defaults = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Notice defaults", groups: { communication: "full" } },
      { authData: owner },
    );
    expect(defaults.permissions).toContain("notifications.settings.edit");
    expect(defaults.permissions).not.toContain("notifications.providers.manage");
    expect(await code(give(guest.userId, { role: `custom:${defaults.id}` }))).toBe("ok");
    expect(
      await code(
        iam.updateCustomRole(
          {
            idempotencyKey: idem(),
            id: defaults.id,
            groups: { communication: "full", settings: "full" },
          },
          { authData: owner },
        ),
      ),
    ).toBe("failed_precondition");
    const [kept] = (await iam.listCustomRoles({ authData: owner })).items.filter(
      (r) => r.id === defaults.id,
    );
    expect(kept?.permissions).not.toContain("notifications.providers.manage");
  });

  it("custom role assignment: refuses one holding settings management, allows a narrow one", async () => {
    const guest = await member("agcustom", guestDomain);
    const settingsRole = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Settings keeper", groups: { settings: "full" } },
      { authData: owner },
    );
    const narrow = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Access reader", groups: { users_access: "read" } },
      { authData: owner },
    );
    expect(await code(give(guest.userId, { role: `custom:${settingsRole.id}` }))).toBe(
      "failed_precondition",
    );
    expect(await code(give(guest.userId, { role: `custom:${narrow.id}` }))).toBe("ok");
  });

  it("an on-domain person may hold admin; nothing changes where single sign-on isn't required", async () => {
    const insider = await member("agin", orgDomain);
    expect(await code(give(insider.userId, { role: "admin" }))).toBe("ok");
    required = false;
    const guest = await member("agopen", guestDomain);
    expect(await code(give(guest.userId, { role: "admin" }))).toBe("ok");
    required = true;
    // The sign-in read lists what such a guest holds (identity refuses their sign-in).
    const held = await iam.guestForbiddenAcademyGrants({
      userId: guest.userId,
      tenantIds: [tenantId],
    });
    expect(held.grants).toEqual([{ tenantId, role: "admin" }]);
    const none = await iam.guestForbiddenAcademyGrants({
      userId: (await member("agnone", guestDomain)).userId,
      tenantIds: [tenantId],
    });
    expect(none.grants).toEqual([]);
  });

  it("custom role edit: refuses making a guest-held role forbidden, counting, naming no one (r3)", async () => {
    const guest = await member("agedit", guestDomain);
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Attendance taker", groups: { users_access: "read" } },
      { authData: owner },
    );
    expect(await code(give(guest.userId, { role: `custom:${role.id}` }))).toBe("ok");
    let refused: unknown = null;
    try {
      await iam.updateCustomRole(
        { idempotencyKey: idem(), id: role.id, groups: { users_access: "read", settings: "full" } },
        { authData: owner },
      );
    } catch (e) {
      refused = e;
    }
    expect(refused).toBeInstanceOf(Error);
    const message = refused instanceof Error ? refused.message : "";
    expect(message).toContain("1 person holding this role is outside its verified domains");
    expect(message).not.toContain(guest.email);
    expect(message).not.toContain("agedit");
    // Nothing changed: the role keeps its narrow permissions, so the guest holds nothing forbidden.
    const [kept] = (await iam.listCustomRoles({ authData: owner })).items.filter(
      (r) => r.id === role.id,
    );
    expect(kept?.permissions.some((p) => p.startsWith("settings."))).toBe(false);
    expect(
      (await iam.guestForbiddenAcademyGrants({ userId: guest.userId, tenantIds: [tenantId] }))
        .grants,
    ).toEqual([]);
    // A rename (nothing added) is never refused.
    expect(
      await code(
        iam.updateCustomRole(
          { idempotencyKey: idem(), id: role.id, name: "Attendance reader" },
          { authData: owner },
        ),
      ),
    ).toBe("ok");
  });

  it("custom role edit: an on-domain holder's role may become settings-managing (r3)", async () => {
    const insider = await member("agedin", orgDomain);
    const role = await iam.createCustomRole(
      { idempotencyKey: idem(), name: "Insider keeper", groups: { users_access: "read" } },
      { authData: owner },
    );
    expect(await code(give(insider.userId, { role: `custom:${role.id}` }))).toBe("ok");
    expect(
      await code(
        iam.updateCustomRole(
          {
            idempotencyKey: idem(),
            id: role.id,
            groups: { users_access: "read", settings: "full" },
          },
          { authData: owner },
        ),
      ),
    ).toBe("ok");
    // The lockout read now lists the insider as an academy-level holder, given in the academy.
    const { holders } = await iam.academyPrivilegedHolders({ tenantIds: [tenantId] });
    expect(holders).toEqual(
      expect.arrayContaining([
        { tenantId, userId: insider.userId, role: `custom:${role.id}`, originAccountId: null },
      ]),
    );
    expect(holders.some((h) => h.role === "coach")).toBe(false);
  });

  it("staff invite: refuses inviting a guest's address as admin, allows coach", async () => {
    const email = `${testSlug("aginv")}@${guestDomain}`;
    expect(
      await code(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email, name: "Guest Admin", role: "admin" },
          { authData: owner },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        iam.createStaffInvite(
          { idempotencyKey: idem(), email, name: "Guest Coach", role: "coach" },
          { authData: owner },
        ),
      ),
    ).toBe("ok");
  });

  it("invite acceptance: refused when the organization required single sign-on since", async () => {
    const email = `${testSlug("agacc")}@${guestDomain}`;
    required = false;
    await iam.createStaffInvite(
      { idempotencyKey: idem(), email, name: "Later Guest", role: "admin" },
      { authData: owner },
    );
    required = true;
    const opened = await iam.exchangeStaffInvite({ code: devInviteCode(email) ?? "" });
    const cookie = (opened.setCookie ?? "").split(";")[0] ?? "";
    const invitee = await identity.createUser({
      email,
      name: "Later Guest",
      password: null,
      givenName: "Later",
      familyName: "Guest",
    });
    const me = authAs({ tenantID: null, userID: invitee.userId, name: "Later Guest" });
    expect(
      await code(iam.acceptStaffInvite({ idempotencyKey: idem(), cookie }, { authData: me })),
    ).toBe("failed_precondition");
  });
});

describe("the lockout and sign-in reads never slice their academies (auth realm r4)", () => {
  const tenants = (n: number) => Array.from({ length: n }, () => toPublicId("tenant", uuidv7()));

  it("refuses 501 academies for the lockout read, never answering for the first 500", async () => {
    expect(await code(iam.academyPrivilegedHolders({ tenantIds: tenants(501) }))).toBe(
      "resource_exhausted",
    );
    // A handful passes (unknown academies hold nothing).
    expect(await iam.academyPrivilegedHolders({ tenantIds: tenants(3) })).toEqual({ holders: [] });
  });

  it("refuses 201 academies for the sign-in read", async () => {
    const someone = toPublicId("user", uuidv7());
    expect(
      await code(iam.guestForbiddenAcademyGrants({ userId: someone, tenantIds: tenants(201) })),
    ).toBe("resource_exhausted");
    expect(
      await iam.guestForbiddenAcademyGrants({ userId: someone, tenantIds: tenants(2) }),
    ).toEqual({ grants: [] });
  });
});
