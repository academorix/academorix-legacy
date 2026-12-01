import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId, newPublicId } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { iam, identity, settings, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  authAs,
  grant,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { issueBackupCodes } from "../actions/backup-codes";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { resetFactorEnforcement } from "../services/factor-enforcement.service";
import { staffResetPorts } from "../actions/staff-factor-reset";

/*
 * ACA-2767: an academy owner or admin resets a staff member's second step (Staff detail, Security,
 * "Reset second step"). Written for `encore test` (not run on the box). Covers: an admin resets a
 * coach (factors and every session gone, the set-up window open, the email, the audit line and the
 * security event, an idempotent replay); every refusal (self, an owner by an admin, the sole owner, a
 * member of another academy, an operator, an Oversight official, a support session, no fresh factor
 * or only the emailed code, an API key, a coach or a branch-scoped admin as the caller, nothing to
 * reset, no reason, the kill switch); tenant isolation (an admin of A resetting someone only in B is
 * not found, and B's member is untouched); and the academy's own factor requirement waiting for the
 * set-up window.
 */

const password = randomBytes(18).toString("base64url");
const REASON = "Lost their phone at the tournament";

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

interface Member {
  userId: string;
  uuid: string;
  email: string;
  token: string;
  auth: () => Promise<AuthData>;
}

/** A person with `role` at `academy`'s root, signed in with a password session switched into it. */
async function member(academy: Academy, role: string, label = "sfr"): Promise<Member> {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Rana Staff",
    password,
    givenName: "Rana",
    familyName: "Staff",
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
  // The switch replaced the session's token (ACA-2769).
  const token = switched.sessionToken ?? signedInToken;
  return {
    userId: u.userId,
    uuid: fromPublicId("user", u.userId),
    email,
    token,
    auth: () => resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

/** An authenticator, a passkey and ten backup codes on the account (never printed). */
async function withFactors(uuid: string): Promise<void> {
  await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
  await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
    VALUES (${`tf-${uuid}`}, ${"sentinel-totp-sfr-never-printed"}, ${"sentinel-codes-sfr-never-printed"}, ${uuid}, true)`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"sentinel-key-sfr-never-printed"}, ${uuid}, ${`cred-${uuid}`}, 0, 'singleDevice', false)`;
  await issueBackupCodes(uuid);
}

/** The caller's AuthData with a second factor proved just now (`factor`, default an authenticator). */
function fresh(a: AuthData, factor: AuthData["secondFactor"] = "totp"): AuthData {
  return { ...a, secondFactor: factor, secondFactorAt: new Date().toISOString() };
}

const reset = (who: AuthData, userId: string, reason = REASON, idempotencyKey = idem()) =>
  identity.resetStaffSecondStep({ userId, idempotencyKey, reason }, { authData: who });

async function factorCounts(uuid: string) {
  const row = await db.queryRow<{
    passkeys: number;
    totp: number;
    codes: number;
    sessions: number;
    enabled: boolean | null;
  }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uuid}) AS passkeys,
           (SELECT count(*)::int FROM "twoFactor" WHERE "userId" = ${uuid}) AS totp,
           (SELECT count(*)::int FROM backup_codes WHERE user_id = ${uuid}) AS codes,
           (SELECT count(*)::int FROM "session" WHERE "userId" = ${uuid}) AS sessions,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${uuid}) AS enabled`;
  return {
    passkeys: row?.passkeys ?? -1,
    totp: row?.totp ?? -1,
    codes: row?.codes ?? -1,
    sessions: row?.sessions ?? -1,
    enabled: row?.enabled === true,
  };
}

async function eventsFor(subjectId: string, action: string) {
  return db.rawQueryAll<{ actor_id: string | null; realm_id: string | null; details: unknown }>(
    `SELECT actor_id, realm_id, details FROM security_events
     WHERE subject_id = $1 AND action = $2 ORDER BY occurred_at`,
    subjectId,
    action,
  );
}

/** End a member's set-up window now (through their own key of the memberships RLS policy). */
async function closeWindow(uuid: string): Promise<void> {
  const tx = await db.begin();
  try {
    await tx.exec`SELECT set_config('app.user_id', ${uuid}, true)`;
    await tx.exec`
      UPDATE memberships SET factor_reset_enrol_until = now() - interval '1 minute'
      WHERE user_id = ${uuid}::uuid`;
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

describe("identity: an owner or admin resets a staff member's second step (ACA-2767)", () => {
  let A: Academy;
  let B: Academy;
  let admin: Member;
  let ownerOne: Member;
  const realMail = staffResetPorts.mail;
  const realFlag = staffResetPorts.flag;

  beforeAll(async () => {
    A = await provision("sfr-a");
    B = await provision("sfr-b");
    admin = await member(A, "admin", "sfradm");
    ownerOne = await member(A, "owner", "sfrown");
  });

  afterEach(() => {
    staffResetPorts.mail = realMail;
    staffResetPorts.flag = realFlag;
    vi.restoreAllMocks();
  });

  it("an admin resets a coach: factors and every session gone, set-up window open, emailed, recorded", async () => {
    const coach = await member(A, "coach", "sfrcoach");
    await withFactors(coach.uuid);
    // A second session on another device: it must end too.
    await getAuth().api.signInEmail({ body: { email: coach.email, password } });
    expect((await factorCounts(coach.uuid)).sessions).toBe(2);

    const mails: { uuid: string; passkeys: number; totp: boolean }[] = [];
    staffResetPorts.mail = async (uuid, result, key) => {
      mails.push({ uuid, passkeys: result.passkeysRemoved, totp: result.totpRemoved });
      await realMail(uuid, result, key);
    };
    const publish = vi.spyOn(auditRecorded, "publish");
    const key = idem();
    const caller = fresh(await admin.auth());
    const done = await reset(caller, coach.userId, REASON, key);

    expect(done.userId).toBe(coach.userId);
    const until = Date.parse(done.enrolUntil);
    expect(until - Date.now()).toBeGreaterThan(6.9 * 24 * 3_600_000);
    expect(until - Date.now()).toBeLessThanOrEqual(7 * 24 * 3_600_000);

    expect(await factorCounts(coach.uuid)).toEqual({
      passkeys: 0,
      totp: 0,
      codes: 0,
      sessions: 0,
      enabled: false,
    });
    // The old session no longer authenticates.
    expect(await outcomeOf(coach.auth())).not.toBe("ok");

    expect(mails).toEqual([{ uuid: coach.uuid, passkeys: 1, totp: true }]);

    const audit = publish.mock.calls
      .map((c) => c[0])
      .filter((m) => m.action === "member.factor_reset");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tenantId: A.tenantId,
      reason: REASON,
      target: { type: "user", id: coach.userId },
    });
    // Never a factor, code or key in the audit line.
    expect(JSON.stringify(audit)).not.toContain("sentinel");

    const events = await eventsFor(coach.userId, "member_factor_reset.done");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor_id: admin.userId, realm_id: A.tenantId });
    const details = events[0]?.details;
    expect(isRecord(details) ? details : {}).toMatchObject({
      role: "admin",
      totp: true,
      passkeys: 1,
      sessions: 2,
    });
    expect(JSON.stringify(events)).not.toContain(REASON);

    // The member's status sends them to set-up first.
    const status = await identity.mySecurity({
      authData: authAs({
        tenantID: A.tenantId,
        userID: coach.userId,
        grants: [grant("coach", A.rootPath)],
      }),
    });
    expect(status.resetSetupUntil).toBe(done.enrolUntil);
    // Academy A has no factor policy: the reset alone makes set-up due now.
    expect(status).toMatchObject({
      requirement: "required",
      enrolmentDue: true,
      graceEndsAt: null,
    });

    // A replay of the same request answers the same and resets nothing again.
    expect(await reset(caller, coach.userId, REASON, key)).toEqual(done);
    expect(await eventsFor(coach.userId, "member_factor_reset.done")).toHaveLength(1);
  });

  it("an owner resets another owner when the academy has two", async () => {
    const ownerTwo = await member(A, "owner", "sfrown2");
    await withFactors(ownerTwo.uuid);
    const done = await reset(fresh(await ownerOne.auth()), ownerTwo.userId);
    expect(done.userId).toBe(ownerTwo.userId);
    expect((await factorCounts(ownerTwo.uuid)).passkeys).toBe(0);
  });

  describe("refusals", () => {
    let coach: Member;

    beforeAll(async () => {
      coach = await member(A, "coach", "sfrkeep");
      await withFactors(coach.uuid);
    });

    it("on yourself", async () => {
      expect(await outcomeOf(reset(fresh(await admin.auth()), admin.userId))).toBe(
        "identity_staff_reset_self",
      );
    });

    it("an owner's factors by an admin", async () => {
      const owner = await member(A, "owner", "sfrown3");
      await withFactors(owner.uuid);
      expect(await outcomeOf(reset(fresh(await admin.auth()), owner.userId))).toBe(
        "identity_staff_reset_owner_needs_owner",
      );
      expect((await factorCounts(owner.uuid)).passkeys).toBe(1);
    });

    it("the academy's only owner, even by an owner over the whole academy", async () => {
      const C = await provision("sfr-c");
      const only = await member(C, "owner", "sfrsole");
      await withFactors(only.uuid);
      // The provisioning owner is not a grant in the store: the academy has one owner.
      const caller: AuthData = { ...fresh(C.owner), userID: newPublicId("user") };
      expect(await outcomeOf(reset(caller, only.userId))).toBe("identity_staff_reset_sole_owner");
      expect((await factorCounts(only.uuid)).passkeys).toBe(1);
    });

    it("a member who also belongs to another academy (account-wide)", async () => {
      const both = await member(A, "coach", "sfrboth");
      await withFactors(both.uuid);
      await identity.addMembership({ userId: both.userId, tenantId: B.tenantId, personas: [] });
      expect(await outcomeOf(reset(fresh(await admin.auth()), both.userId))).toBe(
        "identity_staff_reset_account_wide",
      );
      expect((await factorCounts(both.uuid)).passkeys).toBe(1);
    });

    it("an operator (account-wide, the same answer)", async () => {
      const op = await member(A, "coach", "sfrop");
      await withFactors(op.uuid);
      await support.devAddOperator({ userId: op.userId, capabilities: [] });
      expect(await outcomeOf(reset(fresh(await admin.auth()), op.userId))).toBe(
        "identity_staff_reset_account_wide",
      );
      expect((await factorCounts(op.uuid)).passkeys).toBe(1);
    });

    it("an Oversight official (account-wide, the same answer)", async () => {
      const official = await member(A, "coach", "sfraut");
      await withFactors(official.uuid);
      await db.exec`
        INSERT INTO authority_members (authority_id, user_id, role, all_reach)
        VALUES (${randomUUID()}::uuid, ${official.userId}, 'inspector', true)`;
      expect(await outcomeOf(reset(fresh(await admin.auth()), official.userId))).toBe(
        "identity_staff_reset_account_wide",
      );
    });

    it("inside a support session", async () => {
      const inSupport: AuthData = {
        ...fresh(await ownerOne.auth()),
        actingFor: {
          operatorUserID: newPublicId("user"),
          operatorName: "Sami Support",
          grantID: "sag_staff_reset_test",
          grantScope: "academy",
          sessionID: "ims_staff_reset_test",
          special: false,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      };
      expect(await outcomeOf(reset(inSupport, coach.userId))).toBe(
        "identity_staff_reset_support_session",
      );
    });

    it("without a fresh second step, or with only the code emailed to the caller", async () => {
      // No factor proved this session (and none enrolled): turn one on first.
      expect(await outcomeOf(reset(await admin.auth(), coach.userId))).toBe(
        "step_up_authenticator_required",
      );
      expect(await outcomeOf(reset(fresh(await admin.auth(), "email_code"), coach.userId))).toBe(
        "step_up_authenticator_required",
      );
      // A factor proved long ago is not fresh.
      const stale: AuthData = {
        ...(await admin.auth()),
        secondFactor: "totp",
        secondFactorAt: new Date(Date.now() - 60 * 60_000).toISOString(),
      };
      expect(await outcomeOf(reset(stale, coach.userId))).toMatch(/^step_up_/);
    });

    it("an API key, even an owner's", async () => {
      const key: AuthData = { ...fresh(await ownerOne.auth()), method: "api_key", sessionID: null };
      expect(await outcomeOf(reset(key, coach.userId))).not.toBe("ok");
    });

    it("a coach, or an admin of one branch only", async () => {
      const other = await member(A, "coach", "sfrcaller");
      expect(await outcomeOf(reset(fresh(await other.auth()), coach.userId))).toBe(
        "missing_permission",
      );
      const branchAdmin: AuthData = fresh(
        authAs({
          tenantID: A.tenantId,
          userID: admin.userId,
          grants: [grant("admin", `${A.rootPath}.branch`)],
        }),
      );
      expect(await outcomeOf(reset(branchAdmin, coach.userId))).toBe("missing_permission");
    });

    it("an account with no second step to remove", async () => {
      const bare = await member(A, "front_desk", "sfrbare");
      expect(await outcomeOf(reset(fresh(await admin.auth()), bare.userId))).toBe(
        "identity_staff_reset_nothing_to_reset",
      );
      expect((await factorCounts(bare.uuid)).sessions).toBeGreaterThanOrEqual(1);
    });

    it("without a reason", async () => {
      for (const reason of ["", "   ", "abc", "x".repeat(501), "Lost‮ phone"])
        expect(await outcomeOf(reset(fresh(await admin.auth()), coach.userId, reason))).toBe(
          "identity_staff_reset_reason_required",
        );
    });

    it("with the kill switch off, as if the endpoint did not exist", async () => {
      staffResetPorts.flag = async () => false;
      expect(await outcomeOf(reset(fresh(await ownerOne.auth()), coach.userId))).toBe(
        "identity_staff_reset_unavailable",
      );
    });

    it("every refusal is recorded with its word only", async () => {
      await outcomeOf(reset(fresh(await admin.auth()), admin.userId));
      const rows = await db.rawQueryAll<{ details: unknown }>(
        `SELECT details FROM security_events
         WHERE action = 'member_factor_reset.refused' AND actor_id = $1`,
        admin.userId,
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.some((r) => isRecord(r.details) && r.details.reason === "self")).toBe(true);
      expect(JSON.stringify(rows)).not.toContain(REASON);
    });

    it("left the coach's factors and session untouched through every refusal above", async () => {
      const left = await factorCounts(coach.uuid);
      expect(left.passkeys).toBe(1);
      expect(left.totp).toBe(1);
      expect(left.codes).toBe(10);
      expect(left.sessions).toBeGreaterThanOrEqual(1);
    });
  });

  describe("tenant isolation", () => {
    it("an admin of A resetting someone only in B is not found, and B's member is untouched", async () => {
      const inB = await member(B, "coach", "sfrinb");
      await withFactors(inB.uuid);
      expect(await outcomeOf(reset(fresh(await admin.auth()), inB.userId))).toBe(
        "identity_staff_member_not_found",
      );
      expect(await factorCounts(inB.uuid)).toMatchObject({ passkeys: 1, totp: 1, codes: 10 });
      // Nothing about B's member is recorded against academy A.
      expect(await eventsFor(inB.userId, "member_factor_reset.refused")).toEqual([]);
    });

    it("an unknown or malformed id answers the same", async () => {
      for (const id of [newPublicId("user"), "usr_not-a-real-id", "nonsense"])
        expect(await outcomeOf(reset(fresh(await admin.auth()), id))).toBe(
          "identity_staff_member_not_found",
        );
    });

    it("a client-supplied academy is ignored: the reset reads only the session's academy", async () => {
      const inB = await member(B, "coach", "sfrinb2");
      await withFactors(inB.uuid);
      // The same admin, with B's root path planted in a grant they do not hold: still academy A.
      const planted: AuthData = {
        ...fresh(await admin.auth()),
        grantedPaths: [B.rootPath],
      };
      expect(await outcomeOf(reset(planted, inB.userId))).not.toBe("ok");
      expect((await factorCounts(inB.uuid)).passkeys).toBe(1);
    });
  });
});

/** Sign `who` in again with their password and switch into `academy`; their fresh AuthData. */
async function signInAgain(who: Member, academy: Academy) {
  const { token } = await getAuth().api.signInEmail({ body: { email: who.email, password } });
  const signedIn = await resolveAuth({ authorization: `Bearer ${token}` });
  const switched = await identity.switchTenant(
    { idempotencyKey: idem(), tenantId: academy.tenantId },
    { authData: signedIn },
  );
  const next = switched.sessionToken ?? token;
  return () => resolveAuth({ authorization: `Bearer ${next}` });
}

describe("identity: the server sends a reset member to set-up in every app (ACA-2767)", () => {
  it("an academy with no factor policy: no academy access until they enrol, whatever the client", async () => {
    const E = await provision("sfr-e");
    const owner = await member(E, "owner", "sfreown");
    await withFactors(owner.uuid);
    const coach = await member(E, "coach", "sfrecoach");
    await withFactors(coach.uuid);
    const done = await reset(fresh(await owner.auth()), coach.userId);

    // The next sign-in (any app: the auth handler decides, not the console's gate).
    resetFactorEnforcement();
    const auth = await signInAgain(coach, E);
    const a = await auth();
    expect(a.factorEnrolmentDue).toBe(true);
    expect(a.grants).toEqual([]);
    expect(await identity.mySecurity({ authData: a })).toMatchObject({
      requirement: "required",
      enrolmentDue: true,
      graceEndsAt: null,
      resetSetupUntil: done.enrolUntil,
      accepted: ["totp", "passkey"],
    });

    // Set-up done: access comes back on the very next request, and the window no longer shows.
    await withFactors(coach.uuid);
    const enrolled = await auth();
    expect(enrolled.factorEnrolmentDue).toBeUndefined();
    expect(enrolled.grants.length).toBeGreaterThan(0);
    expect(await identity.mySecurity({ authData: enrolled })).toMatchObject({
      enrolmentDue: false,
      resetSetupUntil: null,
    });
  });

  it("a covered coach inside the policy's grace period is still sent to set-up while the window is open", async () => {
    const D = await provision("sfr-d");
    // An owner with a factor (the policy covers owners too) to do the reset.
    const owner = await member(D, "owner", "sfrdown");
    await withFactors(owner.uuid);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "security.factor.requireFor",
        value: ["owner", "admin", "finance", "front_desk", "coach"],
      },
      { authData: D.owner },
    );
    // A grace period: on its own it would let a factor-less coach in for 14 days.
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.factor.graceDays", value: 14 },
      { authData: D.owner },
    );
    resetFactorEnforcement();
    const coach = await member(D, "coach", "sfrdcoach");
    await withFactors(coach.uuid);
    await reset(fresh(await owner.auth()), coach.userId);

    resetFactorEnforcement();
    const auth = await signInAgain(coach, D);
    const a = await auth();
    expect(a.factorEnrolmentDue).toBe(true);
    expect(a.grants).toEqual([]);
    const s = await identity.mySecurity({ authData: a });
    expect(s).toMatchObject({ requirement: "required", enrolmentDue: true, graceEndsAt: null });
    expect(s.resetSetupUntil).not.toBeNull();

    // Once the window has passed, the policy alone decides again (inside its grace: access).
    await closeWindow(coach.uuid);
    resetFactorEnforcement();
    const after = await auth();
    expect(after.factorEnrolmentDue).toBeUndefined();
    expect(after.grants.length).toBeGreaterThan(0);
    expect(await identity.mySecurity({ authData: after })).toMatchObject({
      requirement: "required",
      enrolmentDue: false,
      resetSetupUntil: null,
    });
  });

  it("a covered coach past the grace period stays sent to set-up after the window closes", async () => {
    const F = await provision("sfr-f");
    const owner = await member(F, "owner", "sfrfown");
    await withFactors(owner.uuid);
    await settings.putValue(
      {
        idempotencyKey: idem(),
        scope: "tenant",
        key: "security.factor.requireFor",
        value: ["owner", "admin", "finance", "front_desk", "coach"],
      },
      { authData: F.owner },
    );
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.factor.graceDays", value: 0 },
      { authData: F.owner },
    );
    resetFactorEnforcement();
    const coach = await member(F, "coach", "sfrfcoach");
    await withFactors(coach.uuid);
    await reset(fresh(await owner.auth()), coach.userId);

    resetFactorEnforcement();
    const auth = await signInAgain(coach, F);
    expect((await auth()).factorEnrolmentDue).toBe(true);
    await closeWindow(coach.uuid);
    resetFactorEnforcement();
    const after = await auth();
    expect(after.factorEnrolmentDue).toBe(true);
    expect(await identity.mySecurity({ authData: after })).toMatchObject({
      enrolmentDue: true,
      resetSetupUntil: null,
    });
  });
});
