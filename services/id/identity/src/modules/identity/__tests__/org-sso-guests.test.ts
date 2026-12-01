import { randomBytes } from "node:crypto";

import { fromPublicId, uuidv7 } from "@academorix/db";
import { APIError as AuthAPIError } from "better-auth/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { ORGANIZATION_SSO_ONLY } from "../actions/password-policy.action";
import {
  enforceOrganizationSso,
  liveOrgSsoDeps,
  ORGANIZATION_GUEST_ROLE_REFUSED,
  ORGANIZATION_SSO_REQUIRED,
  setOrgSsoDepsForTests,
  type GuestRoleFact,
  type OrgSsoCall,
  type OrgSsoDeps,
} from "../actions/org-sso-sign-in";

/*
 * Guests of an organization that requires single sign-on (owner decision, option A, FIG-88;
 * org-sso-rule.ts, org-sso-sign-in.ts):
 *
 *   - the rule binds the addresses on the organization's VERIFIED domains: such a member is
 *     refused every way in but single sign-on, and an owner keeps the break-glass passkey;
 *   - an off-domain guest signs in with a passkey or an email code, and nothing else;
 *   - a guest found holding an owner or admin role is refused every way in and the grant is
 *     flagged in tenancy (member row marked, an audit line per academy);
 *   - a domain verified or removed re-classifies the next sign-in.
 *
 * Memberships and the flag are real (tenancy). Whether the organization requires single sign-on
 * and which domains it verified are pinned: both need a tested provider connection and DNS, which
 * realms.test.ts and sso.test.ts cover.
 */

const password = randomBytes(18).toString("base64url");
const PASSKEY: OrgSsoCall = { path: "/passkey/verify-authentication" };
const EMAIL_CODE: OrgSsoCall = { path: "/sign-in/email-otp" };
const VERIFY_EMAIL_CODE: OrgSsoCall = { path: "/email-otp/verify-email" };
const OTHER_WAYS: OrgSsoCall[] = [
  { path: "/sign-in/email" },
  { path: "/magic-link/verify" },
  { path: "/callback/:id", params: { id: "google" } },
  { path: "/callback/:id", params: { id: "apple" } },
  { path: "/callback/:id", params: { id: "uaepass" } },
  { path: "/verify-email" },
  { path: null },
];

async function person(tag: string, domain: string) {
  const email = `${testSlug(tag)}@${domain}`;
  const user = await identity.createUser({
    email,
    name: `${tag} Saleh`,
    password,
    givenName: tag,
    familyName: "Saleh",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const auth = await resolveAuth({ authorization: `Bearer ${token}` });
  return { email, token, userId: user.userId, uuid: fromPublicId("user", user.userId), auth };
}

async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof AuthAPIError) return { status: e.status, body: e.body };
    throw e;
  }
}

describe("guests of an organization that requires single sign-on", () => {
  const orgDomain = `${testSlug("elite")}.test`;
  const guestDomain = `${testSlug("auditors")}.test`;
  let verified: string[] = [];
  let owner: Awaited<ReturnType<typeof person>>;
  let member: Awaited<ReturnType<typeof person>>;
  let guest: Awaited<ReturnType<typeof person>>;
  let guestAdmin: Awaited<ReturnType<typeof person>>;
  let orgId: string;
  const flagged: GuestRoleFact[] = [];
  let deps: OrgSsoDeps;

  beforeAll(async () => {
    owner = await person("gown", orgDomain);
    member = await person("gmem", orgDomain);
    guest = await person("ggst", guestDomain);
    guestAdmin = await person("gadm", guestDomain);
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy guests",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("gacad"),
      },
      { authData: owner.auth },
    );
    const [org] = (await tenancy.myOrganizations({ authData: owner.auth })).organizations;
    if (!org) throw new Error("the academy made no organization");
    orgId = org.id;
    // Added while the organization does not yet require single sign-on (tenancy refuses granting
    // a guest admin once it does: organization-guests.test.ts in tenancy).
    const adds: [typeof member, "admin" | "viewer"][] = [
      [member, "viewer"],
      [guest, "viewer"],
      [guestAdmin, "admin"],
    ];
    for (const [who, role] of adds)
      await tenancy.addOrganizationMember(
        {
          idempotencyKey: idem(),
          id: orgId,
          email: who.email,
          name: `${role} Saleh`,
          role,
          academyIds: null,
        },
        { authData: owner.auth },
      );
    verified = [orgDomain];
    deps = {
      ...liveOrgSsoDeps,
      ssoRequired: async (accountId) => accountId === orgId,
      ssoLabel: async () => "Microsoft Entra ID",
      verifiedDomains: async (accountId) => (accountId === orgId ? [...verified] : []),
      flagGuestRole: async (fact) => {
        flagged.push(fact);
        await liveOrgSsoDeps.flagGuestRole(fact);
      },
      alert: async () => undefined,
    };
    setOrgSsoDepsForTests(deps);
  });

  afterAll(() => setOrgSsoDepsForTests(null));

  it("lets an off-domain guest in with a passkey or an email code", async () => {
    expect(await enforceOrganizationSso(guest.uuid, PASSKEY, deps)).toEqual({ kind: "allow" });
    expect(await enforceOrganizationSso(guest.uuid, EMAIL_CODE, deps)).toEqual({ kind: "allow" });
    expect(await enforceOrganizationSso(guest.uuid, VERIFY_EMAIL_CODE, deps)).toEqual({
      kind: "allow",
    });
  });

  it("refuses an off-domain guest every other way in, on the server", async () => {
    for (const call of OTHER_WAYS)
      expect(await refusal(enforceOrganizationSso(guest.uuid, call, deps))).toMatchObject({
        status: "FORBIDDEN",
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
    // The real endpoint: a guest's password is refused by the session create hook.
    expect(
      await refusal(getAuth().api.signInEmail({ body: { email: guest.email, password } })),
    ).toMatchObject({ status: "FORBIDDEN", body: { code: ORGANIZATION_SSO_REQUIRED } });
  });

  it("refuses an on-domain member every path except single sign-on and the owner's break-glass", async () => {
    for (const call of [PASSKEY, EMAIL_CODE, ...OTHER_WAYS])
      expect(await refusal(enforceOrganizationSso(member.uuid, call, deps))).toMatchObject({
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
    expect(await enforceOrganizationSso(member.uuid, { path: "/sso/redeem" }, deps)).toEqual({
      kind: "allow",
    });
    // The owner's email code is refused like anyone's; their passkey is the break-glass.
    expect(await refusal(enforceOrganizationSso(owner.uuid, EMAIL_CODE, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    expect(await enforceOrganizationSso(owner.uuid, PASSKEY, deps)).toEqual({
      kind: "break_glass",
      accountIds: [orgId],
    });
  });

  it("refuses a guest holding admin every way in, and flags the grant in tenancy", async () => {
    const before = flagged.length;
    for (const call of [PASSKEY, EMAIL_CODE])
      expect(await refusal(enforceOrganizationSso(guestAdmin.uuid, call, deps))).toMatchObject({
        status: "FORBIDDEN",
        body: { code: ORGANIZATION_GUEST_ROLE_REFUSED },
      });
    expect(flagged.slice(before)).toEqual([
      expect.objectContaining({ accountId: orgId, userId: guestAdmin.userId, role: "admin" }),
      expect.objectContaining({ accountId: orgId, userId: guestAdmin.userId, role: "admin" }),
    ]);
    const refused = await db.queryAll<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE actor_id = ${guestAdmin.userId} AND action = 'sign_in.refused' ORDER BY at`;
    expect(refused.at(-1)?.details).toMatchObject({ reason: "organization_guest_role" });
  });

  it("re-classifies when the organization verifies or removes a domain", async () => {
    // The guests' domain verified: they are members now, bound to single sign-on.
    verified = [orgDomain, guestDomain];
    expect(await refusal(enforceOrganizationSso(guest.uuid, EMAIL_CODE, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    // An on-domain admin is no guest: refused as a member, nothing flagged.
    const before = flagged.length;
    expect(await refusal(enforceOrganizationSso(guestAdmin.uuid, PASSKEY, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    expect(flagged).toHaveLength(before);
    // Removed again: back to guests.
    verified = [orgDomain];
    expect(await enforceOrganizationSso(guest.uuid, EMAIL_CODE, deps)).toEqual({ kind: "allow" });
  });

  it("refuses /sso/redeem for a guest holding admin: single sign-on is no way around the role", async () => {
    const before = flagged.length;
    expect(
      await refusal(enforceOrganizationSso(guestAdmin.uuid, { path: "/sso/redeem" }, deps)),
    ).toMatchObject({ status: "FORBIDDEN", body: { code: ORGANIZATION_GUEST_ROLE_REFUSED } });
    expect(flagged.slice(before)).toEqual([
      expect.objectContaining({ accountId: orgId, userId: guestAdmin.userId, role: "admin" }),
    ]);
  });

  it("cross-realm: a guest admin of strict A signing in through B's connection is refused by A", async () => {
    // Organization B verified the guests' domain (`sso_domains` is unique per domain): through
    // B's connection the guest admin of A is an on-domain member of B.
    const bOwner = await person("gbown", guestDomain);
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: "Academy B",
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug("gbacad"),
      },
      { authData: bOwner.auth },
    );
    const [orgB] = (await tenancy.myOrganizations({ authData: bOwner.auth })).organizations;
    if (!orgB) throw new Error("no organization B");
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgB.id,
        email: guestAdmin.email,
        name: "viewer Saleh",
        role: "viewer",
        academyIds: null,
      },
      { authData: bOwner.auth },
    );
    // B's connection and its verified domain are real rows (r3): B's domains are read live.
    const connectionB = uuidv7();
    await db.exec`
      INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status,
        last_test_at, last_test_passed, created_by, updated_by)
      VALUES (${connectionB}, 'organization', ${orgB.id}, 'oidc', 'Okta', 'configured',
        now(), true, ${bOwner.userId}, ${bOwner.userId})`;
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${uuidv7()}, ${connectionB}, ${guestDomain}, ${`t-${guestDomain}`}, 'verified', now())`;
    expect(await liveOrgSsoDeps.verifiedDomains(orgB.id)).toEqual([guestDomain]);
    // The guest's address is on B's verified domain: B's connection may sign them in.
    const onB = await db.queryRow<{ realm_id: string }>`
      SELECT c.realm_id FROM sso_domains d JOIN sso_connections c ON c.id = d.connection_id
      WHERE d.domain = ${guestAdmin.email.slice(guestAdmin.email.lastIndexOf("@") + 1)}
        AND d.status = 'verified'`;
    expect(onB?.realm_id).toBe(orgB.id);
    const both: OrgSsoDeps = {
      ...deps,
      ssoRequired: async (accountId) => accountId === orgId || accountId === orgB.id,
      verifiedDomains: async (accountId) =>
        accountId === orgB.id
          ? liveOrgSsoDeps.verifiedDomains(accountId)
          : deps.verifiedDomains(accountId),
    };
    expect(
      await refusal(enforceOrganizationSso(guestAdmin.uuid, { path: "/sso/redeem" }, both)),
    ).toMatchObject({
      status: "FORBIDDEN",
      body: { code: ORGANIZATION_GUEST_ROLE_REFUSED },
    });
    // B's on-domain viewer alone (no A role) still gets in through B's single sign-on.
    expect(await enforceOrganizationSso(bOwner.uuid, { path: "/sso/redeem" }, both)).toEqual({
      kind: "allow",
    });
  });

  it("refuses a guest holding a forbidden academy-level role every way in (ruling c)", async () => {
    const academyGuest = await person("gacad", guestDomain);
    const withAcademyRole: OrgSsoDeps = {
      ...deps,
      academyRoles: async (userId) =>
        userId === academyGuest.userId
          ? [{ accountId: orgId, name: "Elite", tenantId: "ten_north", role: "admin" }]
          : [],
    };
    const before = flagged.length;
    for (const call of [PASSKEY, EMAIL_CODE, { path: "/sso/redeem" }])
      expect(
        await refusal(enforceOrganizationSso(academyGuest.uuid, call, withAcademyRole)),
      ).toMatchObject({ status: "FORBIDDEN", body: { code: ORGANIZATION_GUEST_ROLE_REFUSED } });
    // The grant is iam's: nothing is flagged on the organization's member rows.
    expect(flagged).toHaveLength(before);
    const refused = await db.queryAll<{ details: Record<string, unknown> }>`
      SELECT details FROM security_events
      WHERE actor_id = ${academyGuest.userId} AND action = 'sign_in.refused' ORDER BY at`;
    expect(refused.at(-1)?.details).toMatchObject({
      reason: "organization_guest_academy_role",
      academy: "ten_north",
    });
    // On a verified domain the same academy role is no guest's: no refusal for it.
    const insider = await person("gacin", orgDomain);
    const insiderRole: OrgSsoDeps = {
      ...deps,
      academyRoles: async () => [
        { accountId: orgId, name: "Elite", tenantId: "ten_north", role: "admin" },
      ],
    };
    expect(
      await enforceOrganizationSso(insider.uuid, { path: "/sso/redeem" }, insiderRole),
    ).toEqual({
      kind: "allow",
    });
  });

  it("refuses a strict member a new password: their organisation signs them in with SSO", async () => {
    await expect(
      getAuth().api.changePassword({
        body: { currentPassword: password, newPassword: `${password}-new` },
        headers: new Headers({ authorization: `Bearer ${member.token}` }),
      }),
    ).rejects.toMatchObject({ body: { code: ORGANIZATION_SSO_ONLY } });
  });

  it("an organization with no verified domain has no guests: everyone is bound", async () => {
    verified = [];
    expect(await refusal(enforceOrganizationSso(guest.uuid, PASSKEY, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    verified = [orgDomain];
  });
});
