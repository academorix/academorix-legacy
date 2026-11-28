import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { APIError as AuthAPIError } from "better-auth/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../lib/testing";
import { resolveAuth } from "./auth";
import { getAuth } from "./better-auth";
import { db } from "./db";
import {
  enforceOrganizationSso,
  liveOrgSsoDeps,
  ORGANIZATION_GUEST_ROLE_REFUSED,
  ORGANIZATION_SSO_REQUIRED,
  setOrgSsoDepsForTests,
  type GuestRoleFact,
  type OrgSsoCall,
  type OrgSsoDeps,
} from "./org-sso-sign-in";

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
  return { email, userId: user.userId, uuid: fromPublicId("user", user.userId), auth };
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

  it("an organization with no verified domain has no guests: everyone is bound", async () => {
    verified = [];
    expect(await refusal(enforceOrganizationSso(guest.uuid, PASSKEY, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    verified = [orgDomain];
  });
});
