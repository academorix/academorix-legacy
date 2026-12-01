import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { iam, identity, settings, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../infra/database";
import { resetFactorEnforcement } from "../services/factor-enforcement.service";

/*
 * BL 3.1 — the academy's second-factor policy, enforced by the authHandler: a covered role past
 * the grace period without a factor keeps the session but loses its academy grants; enrolling
 * restores them on the next request; other roles and other academies are unaffected.
 */

const password = randomBytes(18).toString("base64url");

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

type Academy = Awaited<ReturnType<typeof provision>>;

/** A member with `role` in `academy`, signed in with a bearer session switched into it. */
async function member(academy: Academy, role: string) {
  const email = `${testSlug("mfa")}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Member",
    password,
    givenName: "Member",
    familyName: "Test",
  });
  await identity.addMembership({ userId: u.userId, tenantId: academy.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role, scopeId: academy.rootScopeId },
    { authData: academy.owner },
  );
  const signedInToken = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  const signedIn = await resolveAuth({ authorization: `Bearer ${signedInToken}` });
  const switched = await identity.switchTenant(
    { idempotencyKey: idem(), tenantId: academy.tenantId },
    { authData: signedIn },
  );
  // A switch replaces the session's token (ACA-2769): `adopt` keeps the newest one.
  const held = { token: switched.sessionToken ?? signedInToken };
  return {
    userId: u.userId,
    get token() {
      return held.token;
    },
    adopt(answer: { sessionToken?: string }) {
      held.token = answer.sessionToken ?? held.token;
    },
    auth: () => resolveAuth({ authorization: `Bearer ${held.token}` }),
  };
}

// The default (owner decisions 2026-10-18 and P-10) is a floor: a tenant value may only add roles.
const DEFAULT_ROLES = ["owner", "admin", "finance", "front_desk"];

async function setPolicy(academy: Academy, requireFor: string[], graceDays: number) {
  for (const [key, value] of [
    ["security.factor.requireFor", requireFor],
    ["security.factor.graceDays", graceDays],
  ] as const)
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key, value },
      { authData: academy.owner },
    );
  resetFactorEnforcement();
}

/** Two-step on, without codes (an account enrolled before ACA-2764, or one that used them all). */
const totpOnly = (userId: string) =>
  db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${fromPublicId("user", userId)}`;

/** Two-step on and backup codes made: the requirement met (ACA-2764). */
const enrolTotp = async (userId: string) => {
  await totpOnly(userId);
  await issueBackupCodes(fromPublicId("user", userId));
};

describe("identity: second-factor enforcement (BL 3.1)", () => {
  let A: Academy;
  let B: Academy;

  beforeAll(async () => {
    A = await provision("mfa-a");
    B = await provision("mfa-b");
  });
  beforeEach(() => resetFactorEnforcement());

  it("during the grace period nothing is blocked; me/security names the deadline", async () => {
    await setPolicy(A, DEFAULT_ROLES, 14);
    const admin = await member(A, "admin");
    const a = await admin.auth();
    expect(a.factorEnrolmentDue).toBeUndefined();
    expect(a.grants.length).toBeGreaterThan(0);
    const s = await identity.mySecurity({ authData: a });
    expect(s).toMatchObject({ requirement: "required", enrolmentDue: false });
    expect(s.graceEndsAt).not.toBeNull();
  });

  it("after the grace period a covered role loses academy access until it enrols", async () => {
    await setPolicy(A, DEFAULT_ROLES, 0);
    const admin = await member(A, "admin");
    const blocked = await admin.auth();
    expect(blocked).toMatchObject({
      tenantID: A.tenantId,
      factorEnrolmentDue: true,
      grants: [],
      grantedPaths: [],
      permissions: [],
    });
    // `me` tells the console this is staff in enrolment, without handing back any grant.
    const asMe = await identity.me({ authData: blocked });
    expect(asMe).toMatchObject({ factorEnrolmentDue: true, consoleRole: "admin", grants: [] });
    // The account and enrolment endpoints still answer, from iam's roles.
    expect(await identity.mySecurity({ authData: blocked })).toMatchObject({
      requirement: "required",
      enrolmentDue: true,
    });

    await enrolTotp(admin.userId);
    const after = await admin.auth(); // a "due" answer is never cached
    expect(after.factorEnrolmentDue).toBeUndefined();
    expect(after.grants.map((g) => g.role)).toContain("admin");
    expect(after.permissions.length).toBeGreaterThan(0);
  });

  it("ACA-2764: a factor without unused backup codes is still due; making codes opens the academy", async () => {
    await setPolicy(A, DEFAULT_ROLES, 0);
    const admin = await member(A, "admin");
    await totpOnly(admin.userId);
    const blocked = await admin.auth();
    expect(blocked).toMatchObject({ factorEnrolmentDue: true, grants: [] });
    expect(await identity.mySecurity({ authData: blocked })).toMatchObject({
      requirement: "required",
      totp: true,
      backupCodesRemaining: 0,
      backupCodesNeeded: true,
      enrolmentDue: true,
    });

    await issueBackupCodes(fromPublicId("user", admin.userId));
    const after = await admin.auth();
    expect(after.factorEnrolmentDue).toBeUndefined();
    expect(after.grants.map((g) => g.role)).toContain("admin");
    expect(await identity.mySecurity({ authData: after })).toMatchObject({
      backupCodesRemaining: 10,
      backupCodesNeeded: false,
      enrolmentDue: false,
      graceEndsAt: null,
    });
  });

  it("ACA-2764: during the grace period a factor without codes is not blocked, but told", async () => {
    await setPolicy(A, DEFAULT_ROLES, 14);
    const admin = await member(A, "admin");
    await totpOnly(admin.userId);
    const a = await admin.auth();
    expect(a.factorEnrolmentDue).toBeUndefined();
    const s = await identity.mySecurity({ authData: a });
    expect(s).toMatchObject({
      requirement: "required",
      backupCodesNeeded: true,
      enrolmentDue: false,
    });
    expect(s.graceEndsAt).not.toBeNull();
  });

  it("roles the policy doesn't name are unaffected", async () => {
    await setPolicy(A, DEFAULT_ROLES, 0);
    const coach = await member(A, "coach");
    const a = await coach.auth();
    expect(a.factorEnrolmentDue).toBeUndefined();
    expect(a.grants.map((g) => g.role)).toContain("coach");
  });

  it("one academy's policy never reaches another academy (tenant isolation)", async () => {
    await setPolicy(A, DEFAULT_ROLES, 0);
    const inB = await member(B, "admin");
    const a = await inB.auth();
    expect(a.tenantID).toBe(B.tenantId);
    expect(a.factorEnrolmentDue).toBeUndefined();
    expect(a.grants.map((g) => g.role)).toContain("admin");

    // The same person, admin in both: blocked in A, unaffected once switched to B.
    const both = await member(A, "admin");
    await identity.addMembership({ userId: both.userId, tenantId: B.tenantId, personas: [] });
    await iam.createGrant(
      { idempotencyKey: idem(), subjectUserId: both.userId, role: "admin", scopeId: B.rootScopeId },
      { authData: B.owner },
    );
    expect((await both.auth()).factorEnrolmentDue).toBe(true);
    both.adopt(
      await identity.switchTenant(
        { idempotencyKey: idem(), tenantId: B.tenantId },
        { authData: await both.auth() },
      ),
    );
    const inBoth = await both.auth();
    expect(inBoth.tenantID).toBe(B.tenantId);
    expect(inBoth.factorEnrolmentDue).toBeUndefined();
    expect(inBoth.grants.length).toBeGreaterThan(0);
  });
});
