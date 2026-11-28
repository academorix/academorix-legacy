import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
// Test-only: whether the organization requires single sign-on and its verified domains are pinned
// (both need a tested provider connection and DNS, which tenancy realms.test.ts and identity
// sso.test.ts cover), as tenancy organization-guests.test.ts does.
import { setOrgGuestDepsForTests } from "../tenancy/org-guests";
import { devInviteCode } from "./invites";

/*
 * CTO ruling c (org-guest-grant-rule.ts, org-guest-grants.ts): in an academy of an organization that
 * requires single sign-on, a guest of that organization (an address on none of its verified
 * domains) is refused, at grant time, the academy's owner or admin role, a custom role holding a
 * settings-management permission, and a single management permission, on every grant path: a
 * direct grant, a staff invite and its acceptance. An on-domain person may hold them, and an
 * ordinary role is never checked. The sign-in read lists what such a person holds.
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
