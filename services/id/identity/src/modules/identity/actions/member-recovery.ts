import { randomInt } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import { staffIntents, type NotificationIntent } from "@academorix/domain";
import { normalizeEmail } from "@academorix/identity";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, iam, notifications, settings, support } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { sendIntents } from "../../../../../../platform/service-kit/notify-intents";
import { hit, hitIp } from "../../../../../../platform/service-kit/rate-limit";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { unusedBackupCodes } from "./backup-codes";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import { holdToFloor, raceToFloor } from "../functions/equal-timing.function";
import { forgetFactorAnswers } from "../services/factor-enforcement.service";
import { authPage, sendAuthEmail, type MemberRecoveryMailStage } from "../services/mailer.service";
import {
  cancelEffect,
  enrolUntilAfter,
  identityShortens,
  isUaePassCallback,
  MEMBER_RECOVERY_CODE_TRIES,
  MEMBER_RECOVERY_CODE_TTL_MS,
  MEMBER_RECOVERY_ENROL_MS,
  MEMBER_RECOVERY_FLAG,
  MEMBER_RECOVERY_LIMITS,
  MEMBER_RECOVERY_LIVE_CODES,
  MEMBER_RECOVERY_WAIT_HOURS_MAX,
  MEMBER_RECOVERY_WAIT_HOURS_MIN,
  MEMBER_RECOVERY_WAIT_SETTING,
  memberRecoveryEligibility,
  memberRecoveryStatusOf,
  memberRecoveryWaitHours,
  newRecoveryToken,
  tokenHash,
  viewOf,
  wellFormedCode,
  wellFormedToken,
  type MemberRecoveryEligibility,
  type MemberRecoveryEnd,
  type MemberRecoveryView,
} from "./member-recovery-rule";
import {
  memberRecoveryDeviceNotice,
  type MemberRecoveryDeviceStage,
} from "./member-recovery-notice";
import { activeMembershipsOf } from "../services/membership-store.service";
import {
  resetOperatorFactorIn,
  type OperatorFactorResetResult,
} from "../../operator/actions/operator-factor-reset.action";
import { platformInteger } from "../functions/platform-settings.function";
import { secondFactorForPath } from "../functions/second-factor.function";
import { authSecret } from "../services/secrets.service";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { revokeTokensBeforeIn } from "./token-revocation";
import {
  codeHash,
  sha256,
  verifyEmailCode,
  type EmailCodeRow,
} from "../functions/verify-email-code.function";

/*
 * Self-serve recovery for a member who lost every second factor (ACA-2768; the rules and the threat
 * model in member-recovery-rule.ts, migration 50). Four public routes, none signed in (the person
 * can't finish signing in, which is the point):
 *
 *   POST /identity/recovery/start    { email, challenge, locale? }  emails a six-digit code to an
 *                                    account that may recover. The SAME answer at the same time for
 *                                    every address (known, unknown, an operator, an official, an
 *                                    account without a second step); why an address can't recover
 *                                    is said only in its own mailbox.
 *   POST /identity/recovery/verify   { email, code, verifier }  the code, typed in the browser that
 *                                    asked (the verifier's SHA-256 is the code's challenge), opens
 *                                    the waiting request (or answers the one already waiting) and
 *                                    hands this browser a status token. Restores nothing.
 *   POST /identity/recovery/status   { token }  the request as the status token's browser sees it.
 *   POST /identity/recovery/cancel   { token }  "This wasn't me" from any device: cancels a waiting
 *                                    request (or closes a completed one's set-up window) and ends
 *                                    every session of the account.
 *
 * After the wait the job (`runMemberRecovery`, every ten minutes) re-checks the account (still no
 * operator, no official) and, in one transaction, clears the factors and every session (the
 * operator reset's core) and opens a 24-hour set-up window: set-up is then due at once in every
 * app (security-status.ts, factor-enforcement.ts). A fresh UAE PASS sign-in that matches the
 * identity the account had verified before the request completes it at once, keeping that session.
 * A sign-in that proves a factor during the wait stops the request (the member found their phone).
 *
 * Every step is a security event (`member_recovery.*`, ids and words only) and an email to the
 * account's address. The request and its completion also reach the member's devices and, where an
 * academy runs SMS, their verified number every time (`account.member_recovery_requested` /
 * `_completed`, member-recovery-notice.ts): in their language, with the SAME "This wasn't me" link
 * as the email and the words to stop it without the email (that link, or a sign-in with their own
 * passkey or authenticator app). The owners of every academy the member belongs to see a notice
 * (`staff.member_recovery_requested`).
 *
 * Behind the platform flag `identity.memberRecovery` (a kill switch read per request): off, or a
 * store that cannot be read, and start / verify answer not_found, no request completes or is
 * shortened. Cancelling and stopping keep working: they only ever protect the account. On in
 * development only until the cancel page that the links open exists (ACA-2786 item 2).
 */

const ACCOUNT_REALM: { kind: string; id: string | null } = { kind: "account", id: null };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The key the emailed code is hashed with: the Better Auth secret (as the Ops sign-in code). */
const codeKey = () => authSecret() ?? "academorix-local-member-recovery-code-key";

export interface StartMemberRecoveryRequest {
  email: string;
  /** SHA-256 (base64url) of a verifier the asking browser keeps; the code works only with it. */
  challenge: string;
  /** The language the page is in: the email is written in it. */
  locale?: string;
}

export interface StartMemberRecoveryResponse {
  /** Always this, for every address. */
  status: "code_sent";
}

export interface VerifyMemberRecoveryRequest {
  email: string;
  code: string;
  /** The verifier whose SHA-256 was the start step's challenge. */
  verifier: string;
}

export interface MemberRecoveryWire extends MemberRecoveryView {
  /** Keep it in this browser to read the request again (`/identity/recovery/status`). */
  statusToken: string;
}

export interface MemberRecoveryTokenRequest {
  token: string;
}

export interface CancelMemberRecoveryResponse {
  /** cancelled: the wait was stopped; closed: the set-up window was closed; ended: it had ended. */
  outcome: "cancelled" | "closed" | "ended";
  /** Sessions of the account that were ended now. */
  sessionsEnded: number;
}

interface RequestRow {
  id: string;
  user_id: string;
  status: string;
  created_at: Date;
  wait_until: Date;
  wait_hours: number;
  shortened_by: string | null;
  enrol_until: Date | null;
}

const REQUEST_COLUMNS = `id, user_id, status, created_at, wait_until, wait_hours, shortened_by, enrol_until`;

const unavailable = () => coded.notFound("identity_member_recovery_unavailable", "not found");
const invalidCode = () =>
  coded.invalidArgument(
    "identity_member_recovery_code_invalid",
    "that code is wrong or no longer valid",
  );
const unknownLink = () =>
  coded.notFound("identity_member_recovery_not_found", "this link is not valid");

// --- the switch and the edges tests replace ------------------------------------------------------

/** Whether the path is switched on: only an answer from the flag store is a reading. */
async function readMemberRecoveryFlag(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: MEMBER_RECOVERY_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("member recovery: flag unreadable; the path stays dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** One account email (the mailer swallows delivery failures; a step never fails on email). */
type Mail = typeof sendAuthEmail;

/** Hand one academy's notices to the notifications service (best effort; never throws). */
type Notify = (intents: NotificationIntent[], tenantId: string) => Promise<void>;

const sendNotices: Notify = (intents, tenantId) =>
  sendIntents((r, o) => notifications.emitIntents(r, o), intents, "member recovery", {
    tenantId,
  });

/**
 * What the routes reach outside their own rules. Tests replace `flag` (in this process only),
 * `mail` (to read the code and the links) and `notify` (to read the devices' notices); nothing else
 * is swapped.
 */
export const memberRecoveryPorts: { flag: () => Promise<boolean>; mail: Mail; notify: Notify } = {
  flag: readMemberRecoveryFlag,
  mail: sendAuthEmail,
  notify: sendNotices,
};

// --- facts about the account ---------------------------------------------------------------------

/** On the Ops roster; "unknown" when the roster can't be read (the rule treats it as on it). */
async function rosterOf(userId: string): Promise<boolean | "unknown"> {
  try {
    return (await support.isOperator({ userId })).operator;
  } catch (e) {
    warn("member recovery: roster unavailable; treating the account as an operator", {
      error: e instanceof Error ? e.name : "error",
    });
    return "unknown";
  }
}

/** An Oversight official (a member of an authority). */
async function officialOf(userId: string): Promise<boolean> {
  const row = await db.queryRow<{ found: boolean }>`
    SELECT EXISTS (SELECT 1 FROM authority_members WHERE user_id = ${userId}) AS found`;
  return row?.found === true;
}

/** A passkey, an authenticator app or unused backup codes. */
async function hasFactorOf(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  if ((row?.passkeys ?? 0) > 0 || row?.totp === true) return true;
  return (await unusedBackupCodes(userUuid)) > 0;
}

async function eligibilityOf(userUuid: string): Promise<MemberRecoveryEligibility> {
  const userId = toPublicId("user", userUuid);
  const [operator, official, hasFactor] = await Promise.all([
    rosterOf(userId),
    officialOf(userId),
    hasFactorOf(userUuid),
  ]);
  return memberRecoveryEligibility({ operator, official, hasFactor });
}

/**
 * The wait in hours: the longest of the platform's `security.recovery.waitHours` and the value of
 * every academy the member is active in (an academy can only lengthen it), bounded to 72..720.
 * Unreadable values are the floor.
 */
export async function memberRecoveryWaitHoursFor(userId: string): Promise<number> {
  const platform = await platformInteger(
    MEMBER_RECOVERY_WAIT_SETTING,
    MEMBER_RECOVERY_WAIT_HOURS_MIN,
    { min: MEMBER_RECOVERY_WAIT_HOURS_MIN, max: MEMBER_RECOVERY_WAIT_HOURS_MAX },
  );
  let academies: unknown[] = [];
  try {
    const tenantIds = (await activeMembershipsOf(userId)).map((m) => String(m.tenantId));
    if (tenantIds.length) {
      const r = await settings.tenantValues({
        tenantIds: tenantIds.slice(0, 50),
        keys: [MEMBER_RECOVERY_WAIT_SETTING],
      });
      academies = r.tenants.map((t) => t.values[MEMBER_RECOVERY_WAIT_SETTING]);
    }
  } catch (e) {
    // The platform's wait (never under the floor) still applies.
    warn("member recovery: academy waits unreadable", {
      error: e instanceof Error ? e.name : "error",
    });
  }
  return memberRecoveryWaitHours(platform, academies);
}

// --- notices -------------------------------------------------------------------------------------

interface Person {
  uuid: string;
  id: string;
  email: string;
  firstName: string | null;
  /** The account's saved language: the devices' notices are written in it. */
  locale: string | null;
}

async function personOf(userUuid: string): Promise<Person | null> {
  const row = await db.queryRow<{ email: string; name: string; locale: string | null }>`
    SELECT email, name, "locale" FROM "user" WHERE id = ${userUuid}`;
  if (!row) return null;
  return {
    uuid: userUuid,
    id: toPublicId("user", userUuid),
    email: row.email,
    firstName: row.name.trim().split(/\s+/)[0] || null,
    locale: row.locale,
  };
}

/** The account's address (the only one an account has: Better Auth keeps one email per user). */
async function mailPerson(
  p: Person,
  stage: MemberRecoveryMailStage,
  at: Date | null,
  url: string | null,
  dedupe: string,
): Promise<void> {
  await memberRecoveryPorts.mail({
    kind: "member_recovery",
    to: p.email,
    stage,
    at,
    ...(url ? { url } : {}),
    firstName: p.firstName,
    dedupe,
  });
}

/**
 * Tell the member's devices and number: an `account.member_recovery_requested` / `_completed` notice
 * in every academy they are active in, on the inbox, push and, where the academy runs SMS, a text to
 * their verified number every time (the email goes separately, from the account mailer). Each carries
 * `link`, the email's own "This wasn't me" link, so the member can stop it without the mailbox
 * (member-recovery-notice.ts). Best effort, after the step committed.
 */
async function tellDevices(
  p: Person,
  stage: MemberRecoveryDeviceStage,
  requestId: string,
  link: string,
  until: Date,
): Promise<void> {
  let tenants: string[] = [];
  try {
    tenants = (await activeMembershipsOf(p.id)).map((m) => String(m.tenantId));
  } catch (e) {
    warn("member recovery: memberships unreadable; devices not told", {
      error: e instanceof Error ? e.name : "error",
    });
    return;
  }
  const notice = memberRecoveryDeviceNotice({
    stage,
    requestId,
    userId: p.id,
    link,
    until,
    locale: p.locale,
    at: new Date(),
  });
  for (const tenantId of tenants) await memberRecoveryPorts.notify([notice], tenantId);
}

/**
 * The owners of every academy the member is active in see a notice (ids only: the member's id, never
 * a name, an address or a reason). The member is never told about themself this way.
 */
async function tellOwners(p: Person, requestId: string): Promise<void> {
  let tenants: string[] = [];
  try {
    tenants = (await activeMembershipsOf(p.id)).map((m) => String(m.tenantId));
  } catch (e) {
    warn("member recovery: memberships unreadable; owners not told", {
      error: e instanceof Error ? e.name : "error",
    });
    return;
  }
  for (const tenantId of tenants) {
    try {
      const { userIds } = await iam.rootOwners({
        authData: authAs({ tenantID: tenantId, name: "Member recovery notice" }),
      });
      const owners = userIds.filter((u) => u !== p.id);
      await sendIntents(
        (r, o) => notifications.emitIntents(r, o),
        staffIntents({
          kind: "member_recovery_requested",
          recordId: requestId,
          data: { memberId: p.id },
          recipientUserIds: owners,
          at: new Date().toISOString(),
        }),
        "member recovery",
        { tenantId },
      );
    } catch (e) {
      warn("member recovery: owners of an academy not told", {
        error: e instanceof Error ? e.name : "error",
      });
    }
  }
}

const recoveryLink = (token: string) => authPage(`/recover/cancel#t=${token}`);

// --- start ---------------------------------------------------------------------------------------

/**
 * Make the code row and send the code, only for an account that may recover; tell an address that
 * can't why, in its own mailbox. Returns nothing the route could leak.
 */
async function issueRecoveryCode(email: string, challenge: string, locale: string | null) {
  const user = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
  if (!user) return;
  const p = await personOf(user.id);
  if (!p) return;
  const eligibility = await eligibilityOf(user.id);
  if (eligibility !== "eligible") {
    await recordSecurityEvent({
      action: "member_recovery.refused",
      subjectId: p.id,
      realm: ACCOUNT_REALM,
      details: { stage: "start", reason: eligibility },
    });
    // One explanation an hour at most, whoever keeps asking.
    await memberRecoveryPorts.mail({
      kind: "member_recovery",
      to: p.email,
      stage: "unavailable",
      at: null,
      firstName: p.firstName,
      dedupe: `unavailable:${p.id}:${Math.floor(Date.now() / 3_600_000)}`,
      locale,
    });
    return;
  }
  const now = new Date();
  const id = uuidv7();
  const code = String(randomInt(0, 10 ** 6)).padStart(6, "0");
  // A new code voids only the live codes of the SAME browser: a stranger asking for the address
  // with another challenge leaves the member's own code alone. At most three live codes per account.
  await db.exec`
    UPDATE member_recovery_codes SET used_at = ${now}
    WHERE user_id = ${user.id} AND challenge = ${challenge} AND used_at IS NULL`;
  await db.exec`
    INSERT INTO member_recovery_codes (id, user_id, code_hash, challenge, created_at, expires_at)
    VALUES (${id}, ${user.id}, ${codeHash(id, code, codeKey())}, ${challenge}, ${now},
            ${new Date(now.getTime() + MEMBER_RECOVERY_CODE_TTL_MS)})`;
  await db.exec`
    UPDATE member_recovery_codes SET used_at = ${now}
    WHERE user_id = ${user.id} AND used_at IS NULL
      AND id NOT IN (SELECT id FROM member_recovery_codes
                     WHERE user_id = ${user.id} AND used_at IS NULL
                     ORDER BY created_at DESC LIMIT ${MEMBER_RECOVERY_LIVE_CODES})`;
  await recordSecurityEvent({
    action: "member_recovery.code_sent",
    subjectId: p.id,
    realm: ACCOUNT_REALM,
    details: {},
  });
  await memberRecoveryPorts.mail({
    kind: "member_recovery_code",
    to: p.email,
    code,
    expiresInMinutes: MEMBER_RECOVERY_CODE_TTL_MS / 60_000,
    dedupe: id,
    locale,
  });
}

/** `POST /identity/recovery/start` — email a code (the same answer for every address). */
export const startMemberRecovery = api(
  // Public on purpose: the person can't sign in. Same answer, same time, for every address.
  { expose: true, auth: false, method: "POST", path: "/identity/recovery/start", sensitive: true },
  async (req: StartMemberRecoveryRequest): Promise<StartMemberRecoveryResponse> =>
    guard(async () => {
      if (!(await memberRecoveryPorts.flag())) throw unavailable();
      const email = normalizeEmail(req.email ?? "");
      if (!EMAIL.test(email) || email.length > 254)
        throw coded.invalidArgument(
          "identity_enter_valid_email_address",
          "enter a valid email address",
        );
      if (!wellFormedToken(req.challenge))
        throw coded.invalidArgument("identity_member_recovery_code_invalid", "bad challenge");
      await hitIp(signupAttempts, MEMBER_RECOVERY_LIMITS.startIp);
      await hit(signupAttempts, MEMBER_RECOVERY_LIMITS.startEmail, email);
      const started = Date.now();
      const work = issueRecoveryCode(email, req.challenge, req.locale ?? null).catch((e: unknown) =>
        warn("member recovery: start failed", {
          error: e instanceof Error ? e.name : "error",
          emailDomain: email.split("@")[1] ?? "",
        }),
      );
      await raceToFloor(work, started);
      return { status: "code_sent" };
    }),
);

// --- verify --------------------------------------------------------------------------------------

/** One more wrong try on a code row; at the limit the row is void. */
async function countMiss(id: string): Promise<void> {
  await db.exec`
    UPDATE member_recovery_codes
    SET attempts = attempts + 1,
        used_at = CASE WHEN attempts + 1 >= ${MEMBER_RECOVERY_CODE_TRIES} THEN now() ELSE used_at END
    WHERE id = ${id} AND used_at IS NULL`;
}

/** The account (internal id) the typed code proves, or null (every refusal is the same). */
async function redeemCode(email: string, code: string, verifier: string): Promise<string | null> {
  const row = await db.queryRow<EmailCodeRow & { user_id: string }>`
    SELECT c.id, c.user_id, c.code_hash, c.challenge, c.attempts, c.expires_at, c.used_at
    FROM member_recovery_codes c JOIN "user" u ON u.id = c.user_id
    WHERE u.email = ${email} AND c.used_at IS NULL AND c.expires_at > now()
      AND c.challenge = ${sha256(verifier)}
    ORDER BY c.created_at DESC LIMIT 1`;
  const verdict = verifyEmailCode({
    row,
    code,
    verifier,
    key: codeKey(),
    now: new Date(),
    maxAttempts: MEMBER_RECOVERY_CODE_TRIES,
  });
  if (!verdict.ok) {
    if (verdict.countMissOn) await countMiss(verdict.countMissOn);
    return null;
  }
  const spent = await db.queryRow<{ user_id: string }>`
    UPDATE member_recovery_codes SET used_at = now()
    WHERE id = ${verdict.requestId} AND used_at IS NULL AND expires_at > now()
    RETURNING user_id`;
  return spent?.user_id ?? null;
}

async function waitingOf(userUuid: string): Promise<RequestRow | null> {
  return db.rawQueryRow<RequestRow>(
    `SELECT ${REQUEST_COLUMNS} FROM member_recovery_requests
     WHERE user_id = $1 AND status = 'waiting'`,
    userUuid,
  );
}

/**
 * Open the waiting request (or answer the one already waiting, handing it to this browser).
 * Returns the row and, for a new one, the cancel token for the notices.
 */
async function openRequest(
  p: Person,
  statusToken: string,
): Promise<{ row: RequestRow; cancelToken: string | null }> {
  const open = await waitingOf(p.uuid);
  if (open) {
    await db.exec`UPDATE member_recovery_requests SET status_hash = ${tokenHash(statusToken)}
                  WHERE id = ${open.id} AND status = 'waiting'`;
    return { row: open, cancelToken: null };
  }
  const waitHours = await memberRecoveryWaitHoursFor(p.id);
  const cancelToken = newRecoveryToken();
  const created = await db.rawQueryRow<RequestRow>(
    `INSERT INTO member_recovery_requests
       (id, user_id, status, wait_until, wait_hours, cancel_hash, status_hash)
     VALUES ($1, $2, 'waiting', now() + make_interval(hours => $3), $3, $4, $5)
     ON CONFLICT DO NOTHING
     RETURNING ${REQUEST_COLUMNS}`,
    uuidv7(),
    p.uuid,
    waitHours,
    tokenHash(cancelToken),
    tokenHash(statusToken),
  );
  if (created) return { row: created, cancelToken };
  // Another browser of the same account opened one a moment earlier: answer with that one.
  const raced = await waitingOf(p.uuid);
  if (!raced) throw coded.aborted("identity_member_recovery_retry", "try again");
  await db.exec`UPDATE member_recovery_requests SET status_hash = ${tokenHash(statusToken)}
                WHERE id = ${raced.id} AND status = 'waiting'`;
  return { row: raced, cancelToken: null };
}

/** `POST /identity/recovery/verify` — the emailed code opens the waiting request. */
export const verifyMemberRecovery = api(
  // Public on purpose: the person can't sign in; the code and this browser's verifier are the proof.
  { expose: true, auth: false, method: "POST", path: "/identity/recovery/verify", sensitive: true },
  async (req: VerifyMemberRecoveryRequest): Promise<MemberRecoveryWire> =>
    guard(async () => {
      if (!(await memberRecoveryPorts.flag())) throw unavailable();
      const email = normalizeEmail(req.email ?? "");
      if (!EMAIL.test(email) || !wellFormedCode(req.code) || !wellFormedToken(req.verifier))
        throw invalidCode();
      await hitIp(signupAttempts, MEMBER_RECOVERY_LIMITS.verifyIp);
      // A wrong code and a right one answer after the same floor (the address says nothing).
      const userUuid = await holdToFloor(() => redeemCode(email, req.code, req.verifier));
      if (!userUuid) throw invalidCode();
      const p = await personOf(userUuid);
      if (!p) throw invalidCode();
      // The mailbox is proved: why the account can't recover may be said now.
      const eligibility = await eligibilityOf(userUuid);
      if (eligibility !== "eligible") {
        await recordSecurityEvent({
          action: "member_recovery.refused",
          subjectId: p.id,
          realm: ACCOUNT_REALM,
          details: { stage: "verify", reason: eligibility },
        });
        throw coded.failedPrecondition(
          "identity_member_recovery_not_available",
          "this account recovers another way",
        );
      }
      const statusToken = newRecoveryToken();
      const { row, cancelToken } = await openRequest(p, statusToken);
      if (cancelToken) {
        await recordSecurityEvent({
          action: "member_recovery.requested",
          actorId: p.id,
          subjectId: p.id,
          realm: ACCOUNT_REALM,
          details: { request: row.id, waitHours: row.wait_hours },
        });
        const link = recoveryLink(cancelToken);
        await mailPerson(p, "requested", new Date(row.wait_until), link, `requested:${row.id}`);
        await tellDevices(p, "requested", row.id, link, new Date(row.wait_until));
        await tellOwners(p, row.id);
      }
      return { ...viewOf(row), statusToken };
    }),
);

// --- status and cancel ---------------------------------------------------------------------------

/** `POST /identity/recovery/status` — the request as the browser holding its status token sees it. */
export const memberRecoveryStatus = api(
  { expose: true, auth: false, method: "POST", path: "/identity/recovery/status", sensitive: true },
  async (req: MemberRecoveryTokenRequest): Promise<MemberRecoveryView> =>
    guard(async () => {
      if (!wellFormedToken(req.token)) throw unknownLink();
      await hitIp(signupAttempts, MEMBER_RECOVERY_LIMITS.statusIp);
      const row = await db.rawQueryRow<RequestRow>(
        `SELECT ${REQUEST_COLUMNS} FROM member_recovery_requests WHERE status_hash = $1
         ORDER BY created_at DESC LIMIT 1`,
        tokenHash(req.token),
      );
      if (!row) throw unknownLink();
      return viewOf(row);
    }),
);

/**
 * `POST /identity/recovery/cancel` — "This wasn't me", from any device and without a session: a
 * waiting request is cancelled, a completed one's set-up window closes, and every session of the
 * account ends (each time it is used: the click says someone else may be in).
 */
export const cancelMemberRecovery = api(
  { expose: true, auth: false, method: "POST", path: "/identity/recovery/cancel", sensitive: true },
  async (req: MemberRecoveryTokenRequest): Promise<CancelMemberRecoveryResponse> =>
    guard(async () => {
      if (!wellFormedToken(req.token)) throw unknownLink();
      await hitIp(signupAttempts, MEMBER_RECOVERY_LIMITS.cancelIp);
      const h = tokenHash(req.token);
      const tx = await db.begin();
      let row: RequestRow | null = null;
      let outcome: CancelMemberRecoveryResponse["outcome"] = "ended";
      let sessionsEnded = 0;
      try {
        row = await tx.rawQueryRow<RequestRow>(
          `SELECT ${REQUEST_COLUMNS} FROM member_recovery_requests
           WHERE cancel_hash = $1 OR close_hash = $1 FOR UPDATE`,
          h,
        );
        if (!row) {
          await tx.rollback();
          throw unknownLink();
        }
        outcome = (() => {
          const effect = cancelEffect({
            status: memberRecoveryStatusOf(row.status),
            enrolUntil: row.enrol_until,
            now: Date.now(),
          });
          return effect === "cancel" ? "cancelled" : effect === "close" ? "closed" : "ended";
        })();
        if (outcome === "cancelled")
          await tx.exec`UPDATE member_recovery_requests
                        SET status = 'cancelled', ended_at = now(), ended_via = 'link'
                        WHERE id = ${row.id} AND status = 'waiting'`;
        if (outcome === "closed")
          await tx.exec`UPDATE member_recovery_requests
                        SET status = 'closed', enrol_until = now(), ended_at = now(), ended_via = 'link'
                        WHERE id = ${row.id} AND status = 'completed'`;
        // ACA-2919: the stamp in this transaction, before the rows go (token-revocation.ts).
        await revokeTokensBeforeIn(tx, {
          userId: toPublicId("user", row.user_id),
          cause: "recovery_cancelled",
        });
        const ended = await tx.queryRow<{ n: number }>`
          WITH d AS (DELETE FROM "session" WHERE "userId" = ${row.user_id} RETURNING 1)
          SELECT count(*)::int AS n FROM d`;
        sessionsEnded = ended?.n ?? 0;
        await recordSecurityEventIn(tx, {
          action: "member_recovery.cancelled",
          subjectId: toPublicId("user", row.user_id),
          realm: ACCOUNT_REALM,
          details: { request: row.id, outcome, sessions: sessionsEnded },
        });
        await tx.commit();
      } catch (e) {
        if (row) await tx.rollback().catch(() => undefined);
        throw e;
      }
      const p = await personOf(row.user_id);
      if (p) {
        forgetFactorAnswers(p.id);
        if (outcome !== "ended")
          await mailPerson(p, "cancelled", null, null, `cancelled:${row.id}:${outcome}`);
      }
      return { outcome, sessionsEnded };
    }),
);

// --- completion ----------------------------------------------------------------------------------

/**
 * Complete one request whose wait is over: re-check the account, then in one transaction clear the
 * factors and sessions (`keepSessionId`: the verified-identity sign-in that shortened the wait),
 * open the 24-hour set-up window and record it; tell the member afterwards. False when there was
 * nothing to complete (not waiting, or the wait isn't over).
 */
export async function completeMemberRecovery(
  requestId: string,
  opts: { keepSessionId?: string | null } = {},
): Promise<boolean> {
  const row = await db.rawQueryRow<RequestRow>(
    `SELECT ${REQUEST_COLUMNS} FROM member_recovery_requests
     WHERE id = $1 AND status = 'waiting' AND wait_until <= now()`,
    requestId,
  );
  if (!row) return false;
  const userId = toPublicId("user", row.user_id);
  const eligibility = await eligibilityOf(row.user_id);
  if (eligibility !== "eligible") {
    const ended: MemberRecoveryEnd = eligibility;
    const moved = await db.queryRow<{ id: string }>`
      UPDATE member_recovery_requests SET status = 'refused', ended_at = now(), ended_via = ${ended}
      WHERE id = ${row.id} AND status = 'waiting' RETURNING id`;
    if (moved)
      await recordSecurityEvent({
        action: "member_recovery.refused",
        subjectId: userId,
        realm: ACCOUNT_REALM,
        details: { stage: "complete", request: row.id, reason: eligibility },
      });
    return false;
  }
  const closeToken = newRecoveryToken();
  const tx = await db.begin();
  let reset: OperatorFactorResetResult | null = null;
  let enrolUntil: Date | null = null;
  try {
    const done = await tx.queryRow<{ enrol_until: Date }>`
      UPDATE member_recovery_requests
      SET status = 'completed', completed_at = now(), close_hash = ${tokenHash(closeToken)},
          enrol_until = now() + make_interval(secs => ${MEMBER_RECOVERY_ENROL_MS / 1000})
      WHERE id = ${row.id} AND status = 'waiting' AND wait_until <= now()
      RETURNING enrol_until`;
    if (!done) {
      await tx.rollback();
      return false;
    }
    enrolUntil = new Date(done.enrol_until);
    reset = await resetOperatorFactorIn(tx, row.user_id, {
      keepSessionId: opts.keepSessionId ?? null,
    });
    await recordSecurityEventIn(tx, {
      action: "member_recovery.completed",
      subjectId: userId,
      realm: ACCOUNT_REALM,
      details: {
        request: row.id,
        totp: reset.totpRemoved,
        passkeys: reset.passkeysRemoved,
        backupCodes: reset.backupCodesRemoved,
        sessions: reset.sessionsEnded,
        shortened: row.shortened_by ?? "none",
      },
    });
    await tx.commit();
  } catch (e) {
    await tx.rollback().catch(() => undefined);
    throw e;
  }
  forgetFactorAnswers(userId);
  const p = await personOf(row.user_id);
  if (p) {
    const until = enrolUntil ?? enrolUntilAfter(Date.now());
    const link = recoveryLink(closeToken);
    await mailPerson(p, "completed", until, link, `completed:${row.id}`);
    await tellDevices(p, "completed", row.id, link, until);
  }
  return true;
}

/**
 * Called by Better Auth after a session is created (better-auth.ts). With a request waiting:
 *   - a sign-in that proved a second factor stops it (the member can use a factor again); always,
 *     whatever the flag says: stopping only ever protects the account;
 *   - a fresh UAE PASS sign-in matching the identity the account verified before the request
 *     shortens the wait to zero and completes it, keeping this session (flag on only).
 * Never throws: a failure here must not fail the sign-in.
 */
export async function memberRecoveryAfterSignIn(
  session: { id: string; userId: string },
  path: string | null | undefined,
): Promise<void> {
  try {
    const row = await waitingOf(session.userId);
    if (!row) return;
    const userId = toPublicId("user", session.userId);
    if (secondFactorForPath(path)) {
      const stopped = await db.queryRow<{ id: string }>`
        UPDATE member_recovery_requests
        SET status = 'cancelled', ended_at = now(), ended_via = 'factor_sign_in'
        WHERE id = ${row.id} AND status = 'waiting' RETURNING id`;
      if (!stopped) return;
      await recordSecurityEvent({
        action: "member_recovery.stopped",
        actorId: userId,
        subjectId: userId,
        realm: ACCOUNT_REALM,
        details: { request: row.id },
      });
      const p = await personOf(session.userId);
      if (p) await mailPerson(p, "stopped", null, null, `stopped:${row.id}`);
      return;
    }
    if (!isUaePassCallback(path) || !(await memberRecoveryPorts.flag())) return;
    const link = await db.queryRow<{ linked: Date; level: string; confirmed: Date | null }>`
      SELECT a."createdAt" AS linked, l.level, l.confirmed_at AS confirmed
      FROM "account" a JOIN uae_pass_links l ON l.uuid = a."accountId"
      WHERE a."userId" = ${session.userId} AND a."providerId" = 'uaepass'
      ORDER BY l.confirmed_at DESC NULLS LAST LIMIT 1`;
    const shortens = identityShortens({
      status: memberRecoveryStatusOf(row.status),
      requestCreatedAt: row.created_at,
      linkCreatedAt: link?.linked ?? null,
      level: link?.level ?? null,
      confirmedAt: link?.confirmed ?? null,
      now: Date.now(),
    });
    if (!shortens) return;
    const moved = await db.queryRow<{ id: string }>`
      UPDATE member_recovery_requests SET wait_until = now(), shortened_by = 'uae_pass'
      WHERE id = ${row.id} AND status = 'waiting' RETURNING id`;
    if (!moved) return;
    await recordSecurityEvent({
      action: "member_recovery.shortened",
      actorId: userId,
      subjectId: userId,
      realm: ACCOUNT_REALM,
      details: { request: row.id, by: "uae_pass" },
    });
    await completeMemberRecovery(row.id, { keepSessionId: session.id });
  } catch (e) {
    warn("member recovery: sign-in hook failed", {
      error: e instanceof Error ? e.name : "error",
    });
  }
}

/** Internal (cron): complete what is due, close set-up windows that passed, drop old codes. */
export const runMemberRecovery = api(
  { expose: false, method: "POST", path: "/internal/identity/member-recovery/run" },
  async (): Promise<{ completed: number; closed: number; codesDeleted: number }> => {
    let completed = 0;
    // Off (or unreadable): nothing completes; requests keep waiting until it is on again.
    if (await memberRecoveryPorts.flag()) {
      const due = await db.queryAll<{ id: string }>`
        SELECT id FROM member_recovery_requests
        WHERE status = 'waiting' AND wait_until <= now()
        ORDER BY wait_until LIMIT 100`;
      for (const r of due) {
        try {
          if (await completeMemberRecovery(r.id)) completed++;
        } catch (e) {
          warn("member recovery: completion failed; retried on the next run", {
            error: e instanceof Error ? e.name : "error",
          });
        }
      }
    }
    const lapsed = await db.queryAll<{ id: string; user_id: string }>`
      UPDATE member_recovery_requests
      SET status = 'closed', ended_at = now(), ended_via = 'window'
      WHERE status = 'completed' AND enrol_until <= now()
      RETURNING id, user_id`;
    for (const r of lapsed)
      await recordSecurityEvent({
        action: "member_recovery.closed",
        subjectId: toPublicId("user", r.user_id),
        realm: ACCOUNT_REALM,
        details: { request: r.id, via: "window" },
      });
    const gone = await db.queryRow<{ n: number }>`
      WITH d AS (DELETE FROM member_recovery_codes WHERE expires_at < now() - interval '1 day'
                 RETURNING 1)
      SELECT count(*)::int AS n FROM d`;
    return { completed, closed: lapsed.length, codesDeleted: gone?.n ?? 0 };
  },
);
