import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId, toPublicId } from "@academorix/db";
import { APIError as AuthAPIError, createEmailVerificationToken } from "better-auth/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import {
  enforceOrganizationSso,
  liveOrgSsoDeps,
  ORGANIZATION_BREAK_GLASS_UNRECORDED,
  ORGANIZATION_SSO_REQUIRED,
  runDerivedSessionCreate,
  setOrgSsoDepsForTests,
  type OrgSsoCall,
  type OrgSsoDeps,
} from "../actions/org-sso-sign-in";

/*
 * An organization that requires single sign-on (CTO ruling, 28 Nov 2026; org-sso-sign-in.ts):
 *
 *   - its members sign in only through single sign-on: a passkey and an email sign-in are refused
 *     by the server (Better Auth's session create hook), with a typed answer naming the
 *     organization and its sign-in;
 *   - every other session create is refused to them by default (security review r5): the
 *     automatic sign-in after `/verify-email`, a create with no path, any path the rule doesn't
 *     list; a derived create (the desktop exchange, Better Auth's re-issue of the request's own
 *     session) only with their own live prior session;
 *   - its owner keeps one break-glass way in, a passkey: allowed only once it is recorded (a
 *     security event and an audit line per academy: actor id, organization id, time), refused
 *     when that record can't be written; its admins are told through notifications, and an alert
 *     that fails leaves the sign-in standing and is itself recorded;
 *   - a non-owner admin has no break-glass;
 *   - an organization that does not require single sign-on is unchanged.
 *
 * Memberships and the alert are real (tenancy); whether an organization requires single sign-on is
 * pinned, as tenancy only lets it be switched on after a tested provider connection (realms.test.ts
 * covers that refusal).
 */

const password = randomBytes(18).toString("base64url");
const PASSKEY: OrgSsoCall = { path: "/passkey/verify-authentication" };
const at = (path: string): OrgSsoCall => ({ path });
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
  return { email, userId: user.userId, uuid: fromPublicId("user", user.userId), auth, token };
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
  return db.queryAll<{
    realm_kind: string | null;
    realm_id: string | null;
    details: Record<string, unknown>;
    at: Date;
  }>`
    SELECT realm_kind, realm_id, details, at FROM security_events
    WHERE actor_id = ${actorId} AND action = ${action} ORDER BY at`;
}

/** The session id behind a session token. */
async function sessionIdOf(token: string): Promise<string> {
  const row = await db.queryRow<{ id: string }>`SELECT id FROM "session" WHERE token = ${token}`;
  if (!row) throw new Error("no session for that token");
  return row.id;
}

/** How many sessions a Better Auth user has. */
async function sessionCount(userUuid: string): Promise<number> {
  return (
    (
      await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${userUuid}`
    )?.n ?? 0
  );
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
  const audits: { accountId: string; userId: string; written: number }[] = [];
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
      academyRoles: liveOrgSsoDeps.academyRoles,
      verifiedDomains: liveOrgSsoDeps.verifiedDomains,
      emailOf: liveOrgSsoDeps.emailOf,
      flagGuestRole: liveOrgSsoDeps.flagGuestRole,
      ssoRequired: async (accountId) => accountId === strictOrg,
      ssoLabel: async (accountId) => (accountId === strictOrg ? LABEL : null),
      priorSessionLive: liveOrgSsoDeps.priorSessionLive,
      record: liveOrgSsoDeps.record,
      auditLine: async (input) => {
        const { written } = await tenancy.recordOrganizationBreakGlass(input);
        audits.push({ accountId: input.accountId, userId: input.userId, written });
      },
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
      expect(await refusal(enforceOrganizationSso(member.uuid, at(path), deps))).toMatchObject({
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
  });

  it("refuses Google One Tap and the phone's native sheets (ID token at /sign-in/social)", async () => {
    for (const provider of ["google", "apple"]) {
      const call: OrgSsoCall = {
        path: "/sign-in/social",
        body: { provider, idToken: { token: `eyJ.${provider}` } },
      };
      expect(await refusal(enforceOrganizationSso(member.uuid, call, deps))).toMatchObject({
        status: "FORBIDDEN",
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
      const refused = await eventsOf(member.userId, "sign_in.refused");
      expect(refused.at(-1)?.details).toMatchObject({ method: provider, route: "sign-in.social" });
    }
  });

  it("lets a member in through single sign-on", async () => {
    expect(await enforceOrganizationSso(member.uuid, at("/sso/redeem"), deps)).toEqual({
      kind: "allow",
    });
    expect(await enforceOrganizationSso(admin.uuid, at("/sso/redeem"), deps)).toEqual({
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
    // One audit line in the organization's one academy, then the admin is told (the viewer and the
    // owner themself are not).
    expect(audits).toEqual([{ accountId: strictOrg, userId: owner.userId, written: 1 }]);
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
  it("refuses /verify-email's automatic sign-in to a new member, and records it", async () => {
    // A new organization member is created unverified; anyone can have a verification email
    // sent. Its link used to sign the member in without single sign-on (security review r5).
    const email = `${testSlug("ossv")}@example.test`;
    await tenancy.addOrganizationMember(
      {
        idempotencyKey: idem(),
        id: strictOrg,
        email,
        name: "New Haddad",
        role: "viewer",
        academyIds: null,
      },
      { authData: owner.auth },
    );
    const row = await db.queryRow<{ id: string; emailVerified: boolean }>`
      SELECT id, "emailVerified" FROM "user" WHERE email = ${email}`;
    if (!row) throw new Error("the new member has no account");
    expect(row.emailVerified).toBe(false);
    const token = await createEmailVerificationToken((await getAuth().$context).secret, email);
    expect(await refusal(getAuth().api.verifyEmail({ query: { token } }))).toMatchObject({
      status: "FORBIDDEN",
      body: { code: ORGANIZATION_SSO_REQUIRED, organization: strictName, sso: LABEL },
    });
    expect(await sessionCount(row.id)).toBe(0);
    const refused = await eventsOf(toPublicId("user", row.id), "sign_in.refused");
    expect(refused.at(-1)).toMatchObject({
      realm_kind: "organization",
      realm_id: strictOrg,
      details: { reason: "organization_sso_required", method: "other", route: "verify-email" },
    });
  });

  it("refuses a create on a path the rule doesn't list, or with none, to a member only", async () => {
    for (const path of ["/sign-up/email", "/change-password", "/callback/:id", "/next/new-way"])
      expect(await refusal(enforceOrganizationSso(member.uuid, at(path), deps))).toMatchObject({
        status: "FORBIDDEN",
        body: { code: ORGANIZATION_SSO_REQUIRED },
      });
    expect(await refusal(enforceOrganizationSso(owner.uuid, null, deps))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    // The real adapter outside any endpoint (no path): the hook refuses, no session is made.
    const before = await sessionCount(member.uuid);
    const adapter = (await getAuth().$context).internalAdapter;
    expect(await refusal(adapter.createSession(member.uuid))).toMatchObject({
      body: { code: ORGANIZATION_SSO_REQUIRED },
    });
    expect(await sessionCount(member.uuid)).toBe(before);
    // Someone in no such organization is unchanged.
    expect(await enforceOrganizationSso(openMember.uuid, at("/verify-email"), deps)).toEqual({
      kind: "allow",
    });
    expect(await enforceOrganizationSso(openMember.uuid, null, deps)).toEqual({ kind: "allow" });
  });

  it("lets a member's derived session through only with their own live prior session", async () => {
    const live = await sessionIdOf(member.token);
    const adminLive = await sessionIdOf(admin.token);
    const reissue = (id: string, userId: string): OrgSsoCall => ({
      path: "/two-factor/enable",
      context: { session: { session: { id, userId } } },
    });
    const sso = { body: { code: ORGANIZATION_SSO_REQUIRED } };
    // Better Auth re-issuing the request's own session (two-step verification on / off).
    expect(await enforceOrganizationSso(member.uuid, reissue(live, member.uuid), deps)).toEqual({
      kind: "allow",
    });
    expect(
      await refusal(enforceOrganizationSso(member.uuid, at("/two-factor/enable"), deps)),
    ).toMatchObject(sso);
    // Someone else's session, or one that names the member but doesn't exist, is no prior session.
    expect(
      await refusal(enforceOrganizationSso(member.uuid, reissue(adminLive, admin.uuid), deps)),
    ).toMatchObject(sso);
    expect(
      await refusal(enforceOrganizationSso(member.uuid, reissue(adminLive, member.uuid), deps)),
    ).toMatchObject(sso);
    expect(
      await refusal(enforceOrganizationSso(member.uuid, reissue(randomUUID(), member.uuid), deps)),
    ).toMatchObject(sso);
    // The sign-in second step (no session) follows a password first step: refused.
    expect(
      await refusal(enforceOrganizationSso(member.uuid, at("/two-factor/verify-totp"), deps)),
    ).toMatchObject(sso);
    // The desktop exchange, marked by identity's own code: its browser session must be live.
    const desktop = (priorSessionId: string) =>
      runDerivedSessionCreate({ via: "desktop_exchange", priorSessionId }, () =>
        enforceOrganizationSso(member.uuid, null, deps),
      );
    expect(await desktop(live)).toEqual({ kind: "allow" });
    expect(await refusal(desktop(adminLive))).toMatchObject(sso);
    // The real adapter with the mark makes the session (the hook reads the mark, not the request).
    const adapter = (await getAuth().$context).internalAdapter;
    const made = await runDerivedSessionCreate(
      { via: "desktop_exchange", priorSessionId: live },
      () => adapter.createSession(member.uuid),
    );
    expect(made.userId).toBe(member.uuid);
    // Once the prior session has ended, neither derived way gets through.
    await db.exec`UPDATE "session" SET "expiresAt" = now() - interval '1 minute' WHERE id = ${live}`;
    expect(await refusal(desktop(live))).toMatchObject(sso);
    expect(
      await refusal(enforceOrganizationSso(member.uuid, reissue(live, member.uuid), deps)),
    ).toMatchObject(sso);
  });

  it("refuses the break-glass sign-in when its record can't be written, and alerts no one", async () => {
    const alerted = alerts.length;
    const noEvent: OrgSsoDeps = {
      ...deps,
      record: async (e) => {
        if (e.action === "sign_in.break_glass") throw new Error("security_events down");
        await deps.record(e);
      },
    };
    const unrecorded = {
      status: "SERVICE_UNAVAILABLE",
      body: { code: ORGANIZATION_BREAK_GLASS_UNRECORDED },
    };
    expect(await refusal(enforceOrganizationSso(owner.uuid, PASSKEY, noEvent))).toMatchObject(
      unrecorded,
    );
    // The audit line is part of the record: no line, no session either.
    const noAudit: OrgSsoDeps = {
      ...deps,
      auditLine: async () => {
        throw new Error("audit down");
      },
    };
    expect(await refusal(enforceOrganizationSso(owner.uuid, PASSKEY, noAudit))).toMatchObject(
      unrecorded,
    );
    expect(alerts).toHaveLength(alerted);
  });

  it("keeps the break-glass sign-in when the alert fails, and records the failure", async () => {
    const before = (await eventsOf(owner.userId, "sign_in.break_glass")).length;
    const noAlert: OrgSsoDeps = {
      ...deps,
      alert: async () => {
        throw new Error("notifications down");
      },
    };
    expect(await enforceOrganizationSso(owner.uuid, PASSKEY, noAlert)).toEqual({
      kind: "break_glass",
      accountIds: [strictOrg],
    });
    expect(await eventsOf(owner.userId, "sign_in.break_glass")).toHaveLength(before + 1);
    expect((await eventsOf(owner.userId, "sign_in.break_glass_alert_failed")).at(-1)).toMatchObject(
      {
        realm_kind: "organization",
        realm_id: strictOrg,
        details: { error: "Error" },
      },
    );
  });
});
