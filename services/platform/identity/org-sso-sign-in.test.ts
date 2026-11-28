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
  ORGANIZATION_SSO_REQUIRED,
  setOrgSsoDepsForTests,
  type OrgSsoDeps,
} from "./org-sso-sign-in";

/*
 * An organization that requires single sign-on (CTO ruling, 28 Nov 2026; org-sso-sign-in.ts):
 *
 *   - its members sign in only through single sign-on: a passkey and an email sign-in are refused
 *     by the server (Better Auth's session create hook), with a typed answer naming the
 *     organization and its sign-in;
 *   - its owner keeps one break-glass way in, a passkey: allowed, recorded (actor id, organization
 *     id, time) and its admins are told through notifications;
 *   - a non-owner admin has no break-glass;
 *   - an organization that does not require single sign-on is unchanged.
 *
 * Memberships and the alert are real (tenancy); whether an organization requires single sign-on is
 * pinned, as tenancy only lets it be switched on after a tested provider connection (realms.test.ts
 * covers that refusal).
 */

const password = randomBytes(18).toString("base64url");
const PASSKEY = "/passkey/verify-authentication";
const LABEL = "Microsoft Entra ID";

async function person(tag: string) {
  const email = `${testSlug(tag)}@example.test`;
  const user = await identity.createUser({
    email,
    name: `${tag} Haddad`,
    password,
    givenName: tag,
    familyName: "Haddad",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const auth = await resolveAuth({ authorization: `Bearer ${token}` });
  return { email, userId: user.userId, uuid: fromPublicId("user", user.userId), auth };
}

/** The refusal a promise ends in: Better Auth's status and body, or null when it went through. */
async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof AuthAPIError) return { status: e.status, body: e.body };
    throw e;
  }
}

/** The security events recorded for a person and an action, oldest first. */
async function eventsOf(actorId: string, action: string) {
  return db.queryAll<{ realm_kind: string | null; realm_id: string | null; at: Date }>`
    SELECT realm_kind, realm_id, at FROM security_events
    WHERE actor_id = ${actorId} AND action = ${action} ORDER BY at`;
}

describe("an organization that requires single sign-on", () => {
  let owner: Awaited<ReturnType<typeof person>>;
  let admin: Awaited<ReturnType<typeof person>>;
  let member: Awaited<ReturnType<typeof person>>;
  let openOwner: Awaited<ReturnType<typeof person>>;
  let openMember: Awaited<ReturnType<typeof person>>;
  let strictOrg: string;
  let strictName: string;
  let openOrg: string;
  const alerts: { accountId: string; userId: string; notified: number }[] = [];
  let deps: OrgSsoDeps;

  async function organizationWith(founder: Awaited<ReturnType<typeof person>>, tag: string) {
    await tenancy.createAcademy(
      {
        idempotencyKey: idem(),
        name: `Academy ${tag}`,
        sports: ["football"],
        country: "AE",
        language: "en",
        slug: testSlug(tag),
      },
      { authData: founder.auth },
    );
    const [org] = (await tenancy.myOrganizations({ authData: founder.auth })).organizations;
    if (!org) throw new Error("the academy made no organization");
    return org;
  }

  async function add(orgId: string, by: typeof owner, who: typeof owner, role: "admin" | "viewer") {
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: orgId,
        email: who.email,
        name: `${role} Haddad`,
        role,
        academyIds: null,
      },
      { authData: by.auth },
    );
  }

  beforeAll(async () => {
    owner = await person("osso");
    admin = await person("ossa");
    member = await person("ossm");
    openOwner = await person("osoo");
    openMember = await person("osom");
    const strict = await organizationWith(owner, "oss");
    strictOrg = strict.id;
    strictName = strict.name;
    openOrg = (await organizationWith(openOwner, "oso")).id;
    await add(strictOrg, owner, admin, "admin");
    await add(strictOrg, owner, member, "viewer");
    await add(openOrg, openOwner, openMember, "viewer");
    deps = {
      memberships: liveOrgSsoDeps.memberships,
      ssoRequired: async (accountId) => accountId === strictOrg,
      ssoLabel: async (accountId) => (accountId === strictOrg ? LABEL : null),
      alert: async (input) => {
        const { notified } = await tenancy.alertOrganizationBreakGlass(input);
        alerts.push({ accountId: input.accountId, userId: input.userId, notified });
      },
    };
    setOrgSsoDepsForTests(deps);
  });

  afterAll(() => setOrgSsoDepsForTests(null));

  it("refuses a member's passkey, naming the organization and its sign-in", async () => {
    const r = await refusal(enforceOrganizationSso(member.uuid, PASSKEY, deps));
    expect(r).toMatchObject({
      status: "FORBIDDEN",
      body: {
        code: ORGANIZATION_SSO_REQUIRED,
        organization: strictName,
        sso: LABEL,
      },
    });
    expect(r?.body?.message).toContain(LABEL);
    const refused = await eventsOf(member.userId, "sign_in.refused");
    expect(refused.at(-1)).toMatchObject({ realm_kind: "organization", realm_id: strictOrg });
  });

  it("refuses a member's email sign-in on the server: password, link and code", async () => {
    // The real endpoint: the session create hook refuses it, no session is made.
    const r = await refusal(getAuth().api.signInEmail({ body: { email: member.email, password } }));
    expect(r).toMatchObject({
      status: "FORBIDDEN",
      body: { code: ORGANIZATION_SSO_REQUIRED, sso: LABEL },
    });
    for (const path of ["/magic-link/verify", "/sign-in/email-otp", "/email-otp/verify-email"])
      expect(await refusal(enforceOrganizationSso(member.uuid, path, deps))).toMatchObject({
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
  });

  it("lets a member in through single sign-on", async () => {
    expect(await enforceOrganizationSso(member.uuid, "/sso/redeem", deps)).toEqual({
      kind: "allow",
    });
    expect(await enforceOrganizationSso(admin.uuid, "/sso/redeem", deps)).toEqual({
      kind: "allow",
    });
  });

  it("lets the owner in with the break-glass passkey, records it and alerts the admins", async () => {
    const before = Date.now();
    expect(await enforceOrganizationSso(owner.uuid, PASSKEY, deps)).toEqual({
      kind: "break_glass",
      accountIds: [strictOrg],
    });
    const recorded = await eventsOf(owner.userId, "sign_in.break_glass");
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ realm_kind: "organization", realm_id: strictOrg });
    expect(recorded[0]?.at.getTime() ?? 0).toBeGreaterThanOrEqual(before - 1000);
    // The admin is told (the viewer and the owner themself are not).
    expect(alerts).toEqual([{ accountId: strictOrg, userId: owner.userId, notified: 1 }]);
    // Only a passkey: the owner's password is refused like anyone's.
    expect(
      await refusal(getAuth().api.signInEmail({ body: { email: owner.email, password } })),
    ).toMatchObject({ body: { code: ORGANIZATION_SSO_REQUIRED } });
  });

  it("gives a non-owner admin no break-glass", async () => {
    expect(await refusal(enforceOrganizationSso(admin.uuid, PASSKEY, deps))).toMatchObject({
      status: "FORBIDDEN",
      body: { code: ORGANIZATION_SSO_REQUIRED, sso: LABEL },
    });
    expect(
      await refusal(getAuth().api.signInEmail({ body: { email: admin.email, password } })),
    ).toMatchObject({ body: { code: ORGANIZATION_SSO_REQUIRED } });
    expect(await eventsOf(admin.userId, "sign_in.break_glass")).toEqual([]);
  });

  it("leaves an organization that does not require single sign-on unchanged", async () => {
    const signedIn = await getAuth().api.signInEmail({
      body: { email: openMember.email, password },
    });
    expect(signedIn.token).toBeTruthy();
    expect(await enforceOrganizationSso(openMember.uuid, PASSKEY, deps)).toEqual({
      kind: "allow",
    });
    expect(await enforceOrganizationSso(openOwner.uuid, PASSKEY, deps)).toEqual({
      kind: "allow",
    });
    expect(await eventsOf(openOwner.userId, "sign_in.break_glass")).toEqual([]);
    expect(await eventsOf(openMember.userId, "sign_in.refused")).toEqual([]);
  });
});
