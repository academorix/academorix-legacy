import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId, uuidv7 } from "@academorix/db";
import type { NotificationIntent } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { iam, identity, settings, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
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
import { factorEnrolmentDue, resetFactorEnforcement } from "../services/factor-enforcement.service";
import type { AuthEmail } from "../services/mailer.service";
import { memberRecoveryAfterSignIn, memberRecoveryPorts } from "../actions/member-recovery";
import { tokenHash } from "../actions/member-recovery-rule";
import { sha256 } from "../functions/verify-email-code.function";

/*
 * ACA-2768: a member who lost every second factor recovers by themself, after a wait. Written for
 * `encore test` (not run on the box). Covers the acceptance tests of the issue:
 *   - the request, the wait, the cancel link and the completion, each with a security event and an
 *     email (and the owners' notice and the devices' notice are handed off);
 *   - "This wasn't me" from another device (no session) ends every session;
 *   - refused for operators and Oversight officials (and an account with no second step);
 *   - no account enumeration: the start step answers the same for every address;
 *   - (fix round 1, D1) the devices and verified number get the email's own link, so the member
 *     stops it from a notice alone when the mail is gone;
 * and the rules around them: the code works only in the asking browser and only five times; the
 * wait is 72 hours and an academy can only lengthen it; nothing completes before the wait; a sign-in
 * that proves a factor stops the request; a UAE PASS identity verified before the request shortens it
 * to zero (and one linked during the wait does not); the kill switch.
 */

const password = randomBytes(18).toString("base64url");
const H = 3_600_000;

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

/** A person with `role` at `academy`'s root, signed in with a password session. */
async function member(academy: Academy, role: string, label: string): Promise<Member> {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Huda Member",
    password,
    givenName: "Huda",
    familyName: "Member",
  });
  await identity.addMembership({ userId: u.userId, tenantId: academy.tenantId, personas: [] });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: u.userId, role, scopeId: academy.rootScopeId },
    { authData: academy.owner },
  );
  const { token } = await getAuth().api.signInEmail({ body: { email, password } });
  return {
    userId: u.userId,
    uuid: fromPublicId("user", u.userId),
    email,
    token,
    auth: () => resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

/** A passkey, an authenticator and backup codes the member can no longer use (never printed). */
async function withFactors(uuid: string): Promise<void> {
  await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${uuid}`;
  await db.exec`INSERT INTO "twoFactor" (id, secret, "backupCodes", "userId", verified)
    VALUES (${`tf-${uuid}`}, ${"sentinel-totp-mr-never-printed"}, ${"sentinel-codes-mr"}, ${uuid}, true)`;
  await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
    VALUES (${`pk-${uuid}`}, ${"sentinel-key-mr-never-printed"}, ${uuid}, ${`cred-${uuid}`}, 0, 'singleDevice', false)`;
  await issueBackupCodes(uuid);
}

async function counts(uuid: string) {
  const row = await db.queryRow<{
    passkeys: number;
    totp: number;
    codes: number;
    sessions: number;
  }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${uuid}) AS passkeys,
           (SELECT count(*)::int FROM "twoFactor" WHERE "userId" = ${uuid}) AS totp,
           (SELECT count(*)::int FROM backup_codes WHERE user_id = ${uuid}) AS codes,
           (SELECT count(*)::int FROM "session" WHERE "userId" = ${uuid}) AS sessions`;
  return {
    passkeys: row?.passkeys ?? -1,
    totp: row?.totp ?? -1,
    codes: row?.codes ?? -1,
    sessions: row?.sessions ?? -1,
  };
}

async function events(subjectId: string, action: string) {
  return db.rawQueryAll<{ details: unknown }>(
    `SELECT details FROM security_events WHERE subject_id = $1 AND action = $2 ORDER BY occurred_at`,
    subjectId,
    action,
  );
}

/** The mails the routes sent, by kind (the real mailer still runs: delivery is skipped in tests). */
const sent: AuthEmail[] = [];
const mailsTo = (to: string, kind: AuthEmail["kind"]) =>
  sent.filter((m) => m.to === to && m.kind === kind);
const codeFor = (to: string): string => {
  const m = mailsTo(to, "member_recovery_code").at(-1);
  return m && m.kind === "member_recovery_code" ? m.code : "";
};
const linkFor = (to: string, stage: string): string => {
  const m = mailsTo(to, "member_recovery")
    .filter((x) => x.kind === "member_recovery" && x.stage === stage)
    .at(-1);
  const url = m && "url" in m ? (m.url ?? "") : "";
  return url.split("#t=")[1] ?? "";
};

/** The notices handed to the notifications service, with the academy each went to. */
const notices: { tenantId: string; intent: NotificationIntent }[] = [];

/** The token in the newest `kind` notice to `userId` (the devices and number carry the link). */
const noticeLinkFor = (
  userId: string,
  kind: "member_recovery_requested" | "member_recovery_completed",
): { token: string; tenantId: string; channels: string[] } | null => {
  const hit = notices
    .filter(
      (x) =>
        x.intent.recipientUserId === userId &&
        x.intent.category === "account" &&
        x.intent.kind === kind,
    )
    .at(-1);
  const i = hit?.intent;
  if (!hit || !i || i.category !== "account") return null;
  if (i.kind !== "member_recovery_requested" && i.kind !== "member_recovery_completed") return null;
  return {
    token: i.data.link.split("#t=")[1] ?? "",
    tenantId: hit.tenantId,
    channels: [...(i.channels ?? [])],
  };
};

/** A browser: its verifier, and the challenge it sends. */
function browser() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: sha256(verifier) };
}

const start = (email: string, challenge: string) =>
  identity.startMemberRecovery({ email, challenge, locale: "en" });

/** Start and verify in one browser: the waiting request and its status token. */
async function openRequest(m: Member) {
  const b = browser();
  await start(m.email, b.challenge);
  return identity.verifyMemberRecovery({
    email: m.email,
    code: codeFor(m.email),
    verifier: b.verifier,
  });
}

/** Make the wait end now (the job reads the database clock). */
async function endWait(uuid: string): Promise<void> {
  await db.exec`UPDATE member_recovery_requests SET wait_until = now() - interval '1 second'
                WHERE user_id = ${uuid} AND status = 'waiting'`;
}

const statusOf = async (uuid: string) =>
  (
    await db.queryRow<{ status: string }>`
      SELECT status FROM member_recovery_requests WHERE user_id = ${uuid}
      ORDER BY created_at DESC LIMIT 1`
  )?.status ?? null;

describe("identity: a member's self-serve recovery after losing every factor (ACA-2768)", () => {
  let A: Academy;
  const realMail = memberRecoveryPorts.mail;
  const realFlag = memberRecoveryPorts.flag;
  const realNotify = memberRecoveryPorts.notify;

  beforeAll(async () => {
    A = await provision("mr-a");
  });

  afterEach(() => {
    memberRecoveryPorts.mail = realMail;
    memberRecoveryPorts.flag = realFlag;
    memberRecoveryPorts.notify = realNotify;
  });

  const capture = () => {
    memberRecoveryPorts.flag = async () => true;
    memberRecoveryPorts.mail = async (m) => {
      sent.push(m);
      await realMail(m);
    };
    memberRecoveryPorts.notify = async (intents, tenantId) => {
      for (const intent of intents) notices.push({ tenantId, intent });
      await realNotify(intents, tenantId);
    };
  };

  describe("no account enumeration on the start step", () => {
    it("answers the same for a member, an unknown address, an operator and an account without a factor", async () => {
      capture();
      const coach = await member(A, "coach", "mrenum");
      await withFactors(coach.uuid);
      const plain = await member(A, "coach", "mrplain");
      const op = await member(A, "coach", "mrop");
      await withFactors(op.uuid);
      await support.devAddOperator({ userId: op.userId, capabilities: [] });
      const unknown = `${testSlug("mrnobody")}@example.test`;
      const answers = await Promise.all(
        [coach.email, plain.email, op.email, unknown].map((e) => start(e, browser().challenge)),
      );
      expect(answers).toEqual([
        { status: "code_sent" },
        { status: "code_sent" },
        { status: "code_sent" },
        { status: "code_sent" },
      ]);
      // Only the member who may recover gets a code; the others learn why in their own mailbox.
      expect(mailsTo(coach.email, "member_recovery_code")).toHaveLength(1);
      expect(mailsTo(plain.email, "member_recovery_code")).toHaveLength(0);
      expect(mailsTo(op.email, "member_recovery_code")).toHaveLength(0);
      expect(
        mailsTo(op.email, "member_recovery").some(
          (m) => m.kind === "member_recovery" && m.stage === "unavailable",
        ),
      ).toBe(true);
      expect(sent.some((m) => m.to === unknown)).toBe(false);
      // The code is stored only as a keyed hash.
      const row = await db.queryRow<{ code_hash: string }>`
        SELECT code_hash FROM member_recovery_codes WHERE user_id = ${coach.uuid}`;
      expect(row?.code_hash).not.toContain(codeFor(coach.email));
    });

    it("limits one address to three starts an hour, for every address alike", async () => {
      capture();
      const unknown = `${testSlug("mrlimit")}@example.test`;
      for (let i = 0; i < 3; i++) await start(unknown, browser().challenge);
      expect(await outcomeOf(start(unknown, browser().challenge))).toBe("rate_limited");
    });
  });

  describe("the code", () => {
    it("works only in the browser that asked, and five wrong tries void it", async () => {
      capture();
      const m = await member(A, "coach", "mrcode");
      await withFactors(m.uuid);
      const asker = browser();
      await start(m.email, asker.challenge);
      const code = codeFor(m.email);
      // Another browser with the right code: refused, and the asker's code still works.
      expect(
        await outcomeOf(
          identity.verifyMemberRecovery({ email: m.email, code, verifier: browser().verifier }),
        ),
      ).toBe("identity_member_recovery_code_invalid");
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i++)
        expect(
          await outcomeOf(
            identity.verifyMemberRecovery({
              email: m.email,
              code: wrong,
              verifier: asker.verifier,
            }),
          ),
        ).toBe("identity_member_recovery_code_invalid");
      // Void after five misses: the right code no longer works either.
      expect(
        await outcomeOf(
          identity.verifyMemberRecovery({ email: m.email, code, verifier: asker.verifier }),
        ),
      ).toBe("identity_member_recovery_code_invalid");
      expect(await statusOf(m.uuid)).toBeNull();
    });
  });

  describe("the request, the wait, the cancel link and the completion", () => {
    it("the request waits 72 hours, removes nothing, is recorded, mailed and told to the owners", async () => {
      capture();
      const m = await member(A, "coach", "mrreq");
      await withFactors(m.uuid);
      const before = Date.now();
      const r = await openRequest(m);
      expect(r.status).toBe("waiting");
      expect(r.shortened).toBe(false);
      const wait = Date.parse(r.waitUntil) - before;
      expect(wait).toBeGreaterThan(71.9 * H);
      expect(wait).toBeLessThan(72.1 * H);
      expect(r.statusToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // Nothing removed yet: the code (the mailbox) alone never restores a second step at once.
      expect(await counts(m.uuid)).toMatchObject({ passkeys: 1, totp: 1 });
      expect(await events(m.userId, "member_recovery.requested")).toHaveLength(1);
      expect(linkFor(m.email, "requested")).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // Only hashes are stored.
      const stored = await db.queryRow<{ cancel_hash: string; status_hash: string }>`
        SELECT cancel_hash, status_hash FROM member_recovery_requests WHERE user_id = ${m.uuid}`;
      expect(stored?.cancel_hash).toBe(tokenHash(linkFor(m.email, "requested")));
      expect(stored?.status_hash).toBe(tokenHash(r.statusToken));
      // The status token reads it back; asking again answers the same request.
      expect((await identity.memberRecoveryStatus({ token: r.statusToken })).status).toBe(
        "waiting",
      );
      const again = await openRequest(m);
      expect(again.waitUntil).toBe(r.waitUntil);
      expect(await events(m.userId, "member_recovery.requested")).toHaveLength(1);
      // The job does nothing before the wait.
      await identity.runMemberRecovery();
      expect(await statusOf(m.uuid)).toBe("waiting");
      expect((await counts(m.uuid)).passkeys).toBe(1);
    });

    it("an academy lengthens the wait; it never shortens it", async () => {
      capture();
      const B = await provision("mr-b");
      await settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "security.recovery.waitHours", value: 120 },
        { authData: B.owner },
      );
      const m = await member(B, "coach", "mrlong");
      await withFactors(m.uuid);
      const before = Date.now();
      const r = await openRequest(m);
      expect(Date.parse(r.waitUntil) - before).toBeGreaterThan(119.9 * H);
      // Below the platform's 72 hours is refused by the setting itself.
      expect(
        await outcomeOf(
          settings.putValue(
            {
              idempotencyKey: idem(),
              scope: "tenant",
              key: "security.recovery.waitHours",
              value: 24,
            },
            { authData: B.owner },
          ),
        ),
      ).not.toBe("ok");
    });

    it("after the wait: factors and sessions cleared, set-up due for 24 hours, recorded and mailed", async () => {
      capture();
      const m = await member(A, "coach", "mrdone");
      await withFactors(m.uuid);
      await openRequest(m);
      await endWait(m.uuid);
      const ran = await identity.runMemberRecovery();
      expect(ran.completed).toBeGreaterThanOrEqual(1);
      expect(await statusOf(m.uuid)).toBe("completed");
      expect(await counts(m.uuid)).toEqual({ passkeys: 0, totp: 0, codes: 0, sessions: 0 });
      expect(await outcomeOf(m.auth())).not.toBe("ok");
      const done = await events(m.userId, "member_recovery.completed");
      expect(done).toHaveLength(1);
      expect(JSON.stringify(done)).not.toContain("sentinel");
      expect(linkFor(m.email, "completed")).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // Set-up is due at once in the academy, whatever its policy says.
      resetFactorEnforcement();
      expect(await factorEnrolmentDue(m.userId, A.tenantId, ["coach"])).toBe(true);
      const window = await db.queryRow<{ hours: number }>`
        SELECT extract(epoch FROM enrol_until - completed_at)::int / 3600 AS hours
        FROM member_recovery_requests WHERE user_id = ${m.uuid}`;
      expect(window?.hours).toBe(24);
    });

    it("This wasn't me, from another device without a session: cancelled, every session ended", async () => {
      capture();
      const m = await member(A, "coach", "mrcancel");
      await withFactors(m.uuid);
      // A second device signed in too.
      await getAuth().api.signInEmail({ body: { email: m.email, password } });
      expect((await counts(m.uuid)).sessions).toBe(2);
      await openRequest(m);
      const token = linkFor(m.email, "requested");
      const out = await identity.cancelMemberRecovery({ token });
      expect(out).toEqual({ outcome: "cancelled", sessionsEnded: 2 });
      expect(await statusOf(m.uuid)).toBe("cancelled");
      expect(await counts(m.uuid)).toMatchObject({ sessions: 0, passkeys: 1, totp: 1 });
      expect(await events(m.userId, "member_recovery.cancelled")).toHaveLength(1);
      expect(
        mailsTo(m.email, "member_recovery").some(
          (x) => x.kind === "member_recovery" && x.stage === "cancelled",
        ),
      ).toBe(true);
      // The job never completes a cancelled request.
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      expect(await statusOf(m.uuid)).toBe("cancelled");
      // The link again: it had ended, and sessions end again.
      await getAuth().api.signInEmail({ body: { email: m.email, password } });
      expect(await identity.cancelMemberRecovery({ token })).toEqual({
        outcome: "ended",
        sessionsEnded: 1,
      });
      // A made-up token is not found.
      expect(
        await outcomeOf(
          identity.cancelMemberRecovery({ token: randomBytes(32).toString("base64url") }),
        ),
      ).toBe("identity_member_recovery_not_found");
    });

    it("the completion's link closes the set-up window and ends every session", async () => {
      capture();
      const m = await member(A, "coach", "mrclose");
      await withFactors(m.uuid);
      await openRequest(m);
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      await getAuth().api.signInEmail({ body: { email: m.email, password } });
      const out = await identity.cancelMemberRecovery({ token: linkFor(m.email, "completed") });
      expect(out).toEqual({ outcome: "closed", sessionsEnded: 1 });
      expect(await statusOf(m.uuid)).toBe("closed");
    });

    it("the mail is gone: the devices' and number's notice alone stops the request", async () => {
      // The person holding the mailbox opened the request and deleted the mail; the member's phone
      // got the notice (inbox, push and a text every time) with the email's own link.
      capture();
      const m = await member(A, "coach", "mrdevice");
      await withFactors(m.uuid);
      await getAuth().api.signInEmail({ body: { email: m.email, password } });
      await openRequest(m);
      const notice = noticeLinkFor(m.userId, "member_recovery_requested");
      expect(notice?.tenantId).toBe(A.tenantId);
      expect(notice?.channels).toEqual(["in_app", "push", "sms"]);
      expect(notice?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(notice?.token).toBe(linkFor(m.email, "requested"));
      // The old notice kind, whose words sent the member back to the email, is gone.
      expect(
        notices.some(
          (x) => x.intent.recipientUserId === m.userId && x.intent.kind === "access_changed",
        ),
      ).toBe(false);
      const out = await identity.cancelMemberRecovery({ token: notice?.token ?? "" });
      expect(out).toEqual({ outcome: "cancelled", sessionsEnded: 2 });
      expect(await statusOf(m.uuid)).toBe("cancelled");
      expect(await counts(m.uuid)).toMatchObject({ sessions: 0, passkeys: 1, totp: 1 });
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      expect(await statusOf(m.uuid)).toBe("cancelled");
    });

    it("the completion's notice carries the close link: it closes set-up and ends every session", async () => {
      capture();
      const m = await member(A, "coach", "mrdevclose");
      await withFactors(m.uuid);
      await openRequest(m);
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      const notice = noticeLinkFor(m.userId, "member_recovery_completed");
      expect(notice?.channels).toEqual(["in_app", "push", "sms"]);
      expect(notice?.token).toBe(linkFor(m.email, "completed"));
      // Whoever signed in after the clearing (by the mailbox) is signed out by the notice's link.
      await getAuth().api.signInEmail({ body: { email: m.email, password } });
      const out = await identity.cancelMemberRecovery({ token: notice?.token ?? "" });
      expect(out).toEqual({ outcome: "closed", sessionsEnded: 1 });
      expect(await statusOf(m.uuid)).toBe("closed");
    });
  });

  describe("refused for operators and officials", () => {
    it("an operator gets no code, and a request waiting when they join the roster never completes", async () => {
      capture();
      const m = await member(A, "coach", "mrlateop");
      await withFactors(m.uuid);
      await openRequest(m);
      await support.devAddOperator({ userId: m.userId, capabilities: [] });
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      expect(await statusOf(m.uuid)).toBe("refused");
      expect((await counts(m.uuid)).passkeys).toBe(1);
      expect(await events(m.userId, "member_recovery.refused")).not.toHaveLength(0);
    });

    it("an Oversight official gets no code", async () => {
      capture();
      const m = await member(A, "coach", "mrofficial");
      await withFactors(m.uuid);
      await db.exec`
        INSERT INTO authority_members (authority_id, user_id, role, all_reach)
        VALUES (${randomUUID()}::uuid, ${m.userId}, 'inspector', true)`;
      expect(await start(m.email, browser().challenge)).toEqual({ status: "code_sent" });
      expect(mailsTo(m.email, "member_recovery_code")).toHaveLength(0);
      expect(await events(m.userId, "member_recovery.refused")).toHaveLength(1);
    });
  });

  describe("what ends a wait early", () => {
    it("a sign-in that proves a factor stops the request (the member found their phone)", async () => {
      capture();
      const m = await member(A, "coach", "mrstop");
      await withFactors(m.uuid);
      await openRequest(m);
      await memberRecoveryAfterSignIn(
        { id: randomUUID(), userId: m.uuid },
        "/two-factor/verify-totp",
      );
      expect(await statusOf(m.uuid)).toBe("cancelled");
      expect(await events(m.userId, "member_recovery.stopped")).toHaveLength(1);
      // A password-only sign-in (no factor) stops nothing.
      const n = await member(A, "coach", "mrnostop");
      await withFactors(n.uuid);
      await openRequest(n);
      await memberRecoveryAfterSignIn({ id: randomUUID(), userId: n.uuid }, "/sign-in/email");
      expect(await statusOf(n.uuid)).toBe("waiting");
    });

    it("a UAE PASS identity verified before the request shortens the wait to zero, keeping that session", async () => {
      capture();
      const m = await member(A, "coach", "mruae");
      await withFactors(m.uuid);
      const uuid = testSlug("uaepass-uuid");
      await db.exec`
        INSERT INTO "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
        VALUES (${uuidv7()}, ${uuid}, 'uaepass', ${m.uuid}, now() - interval '30 days', now())`;
      await db.exec`
        INSERT INTO uae_pass_links (uuid, level, confirmed_at) VALUES (${uuid}, 'sop2', now() - interval '30 days')`;
      await openRequest(m);
      // The UAE PASS sign-in: its profile is confirmed now, then the session is made.
      await db.exec`UPDATE uae_pass_links SET confirmed_at = now() WHERE uuid = ${uuid}`;
      const kept = randomUUID();
      await db.exec`
        INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
        VALUES (${kept}, now() + interval '1 day', ${randomUUID()}, now(), now(), ${m.uuid})`;
      await memberRecoveryAfterSignIn({ id: kept, userId: m.uuid }, "/oauth2/callback/uaepass");
      expect(await statusOf(m.uuid)).toBe("completed");
      expect(await events(m.userId, "member_recovery.shortened")).toHaveLength(1);
      const c = await counts(m.uuid);
      expect(c).toMatchObject({ passkeys: 0, totp: 0, sessions: 1 });
    });

    it("a UAE PASS identity linked during the wait shortens nothing", async () => {
      capture();
      const m = await member(A, "coach", "mruaelate");
      await withFactors(m.uuid);
      await openRequest(m);
      const uuid = testSlug("uaepass-late");
      await db.exec`
        INSERT INTO "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
        VALUES (${uuidv7()}, ${uuid}, 'uaepass', ${m.uuid}, now(), now())`;
      await db.exec`
        INSERT INTO uae_pass_links (uuid, level, confirmed_at) VALUES (${uuid}, 'sop3', now())`;
      await memberRecoveryAfterSignIn(
        { id: randomUUID(), userId: m.uuid },
        "/oauth2/callback/uaepass",
      );
      expect(await statusOf(m.uuid)).toBe("waiting");
      expect((await counts(m.uuid)).passkeys).toBe(1);
    });
  });

  describe("the kill switch", () => {
    it("off: the start and code routes are not there and nothing completes; cancelling still works", async () => {
      capture();
      const m = await member(A, "coach", "mroff");
      await withFactors(m.uuid);
      await openRequest(m);
      memberRecoveryPorts.flag = async () => false;
      expect(await outcomeOf(start(m.email, browser().challenge))).toBe(
        "identity_member_recovery_unavailable",
      );
      await endWait(m.uuid);
      await identity.runMemberRecovery();
      expect(await statusOf(m.uuid)).toBe("waiting");
      const out = await identity.cancelMemberRecovery({ token: linkFor(m.email, "requested") });
      expect(out.outcome).toBe("cancelled");
    });
  });
});
