import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, support } from "~encore/clients";

import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, type RateLimitRule } from "#lib/rate-limit";
import { STEP_UP_AUTHENTICATOR_REQUIRED } from "#lib/step-up";
import { getAuth } from "../../identity/services/better-auth.service";
import { recordAudit } from "../../identity/functions/audit-publish.function";
import {
  consumeBackupCode,
  factorCodesLocked,
  recordFactorFailure,
  resetFactorFailures,
} from "../../identity/actions/backup-codes";
import { idempotencyStore, signupAttempts, stepUpCodes, stepUpProofs } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { sendAuthEmail } from "../../identity/services/mailer.service";
import { platformInteger } from "../../identity/functions/platform-settings.function";
import { stepUpPolicy } from "../services/step-up-policy.service";
import { lockOperatorSession } from "../../operator/services/operator-session.service";
import { lockMemberSession } from "../../session_lock/services/session-lock.service";
import { recordLockEvent } from "../../session_lock/events/session-lock-events.event";
import { lockReasonOf } from "../../session_lock/functions/session-lock-rule.function";
import { authSecret, isLocal } from "../../identity/services/secrets.service";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import {
  rotateCallerSession,
  type RotatedCredential,
} from "../../identity/actions/session-rotation";
import { noteEmailUnlock } from "../../identity/actions/email-unlock";
import {
  emailUnlockNoticeDue,
  emailUnlockSurfaceOf,
  wasntMeLinkDue,
} from "../../identity/actions/email-unlock-rule";
import {
  EMAIL_STEP_UP_FOR_ENROLLED_FLAG,
  emailStepUpAllowed,
  emailStepUpFlagOn,
  emailUnlockEscape,
} from "../../identity/actions/step-up-email-rule";
import { sessionIdOf } from "../../identity/actions/session-ref";

/*
 * Step-up (apps/academorix/docs/src/internal/policies/tenant-erasure.md, row 7.10): a signed-in member proves a second factor
 * again, and the session row's `secondFactorAt` is stamped. platform/service-kit/step-up.ts then lets a
 * destructive action (closing the academy) through for a few minutes.
 *
 *   POST /identity/me/step-up        { code }   a 6-digit authenticator code, a backup code, or the
 *                                                code emailed by the next endpoint
 *   POST /identity/me/step-up/code                  email a 6-digit code to the member's own address
 *                                                   (board EditorStepUp: "passkey or code by email")
 *
 * Better Auth checks the code against the session (its signed-in verify mode, which has no
 * per-account lockout), so the attempts are limited here, per user. Refused inside an
 * Impersonation Session (an operator never proves the member's factor) and for a member with no
 * second factor turned on — including one mid-enrolment, whose verify would finish enabling it.
 * A verified code also records which factor it was (`secondFactor`: totp / backup_code) so a
 * password sign-in is upgraded in place — the Operator Console accepts it like a sign-in with a
 * code (platform/service-kit/support-access.ts) — and only a code Better Auth verified gets here: the session is
 * never touched on a refusal. A passkey is proved by signing in with it (a sign-in with a factor
 * counts; Better Auth verifies the assertion and the session hook stamps the factor).
 *
 * The emailed code: 6 digits, valid 10 minutes, one live code per member (a new one replaces it),
 * single use, 5 wrong guesses burn it, at most 3 sent per 15 minutes. Only the SHA-256 of user +
 * code is kept (cache), never the code; it is never logged. The address is the member's own, read
 * from the session's user row (the request carries none), and the answer is the same whether or not
 * the mail was delivered (a delivery problem is logged by the mailer, never thrown). A member without
 * two-step verification, and no passkey, can confirm this way. A member who HAS an authenticator app or a
 * passkey is refused the emailed code at both ends (send and confirm), because a stolen session plus the
 * mailbox must never beat the enrolled factor (security review, 16 Nov) — unless the platform flag
 * `identity.emailStepUpForEnrolled` is on (ACA-2901, CTO 30 Nov: the lock screen and every "Confirm
 * it's you" always offer the emailed code, so an idle lock never leaves a member with nothing but a
 * passkey prompt; OFF in production until the CTO decides; the rule is step-up-email-rule.ts). It always stamps
 * `secondFactor = email_code` (never keeping an older label: a passkey or authenticator label from
 * the sign-in must not lend its strength to a mailbox-only proof, check 17 Nov), which no operator
 * surface and no realm accepts: an operator never confirms with an emailed code, and a realm that
 * requires a second factor (judgeRealmSession, realm-policy.ts) counts `email_code` as none. So the
 * emailed code is also refused (send and confirm, `step_up_authenticator_required`) while a realm's
 * second factor is due (`AuthData.realmFactorDue`) and to an authority principal (an Oversight
 * official): their requirement is met only by an authenticator app, a backup code, a passkey or the
 * provider's own MFA. With the flag on, every emailed-code confirmation by a member who has a
 * passkey or an app also writes its own audit line (hashed IP / UA) and tells the member by email
 * and in the inbox, with a signed, single-use "This wasn't me" link that ends every session
 * (email-unlock.ts, wasnt-me.ts; ACA-2901 f4).
 *
 * The lock screen's escape (CTO ruling 30 Nov, ACA-2901 vs ACA-2765): a member whose only factor
 * is a passkey may UNLOCK their own locked session (`AuthData.sessionLocked`) with the emailed code
 * whatever the flag (step-up-email-rule.ts `emailUnlockEscape`), so an idle lock never leaves them
 * with nothing but a passkey prompt. Never an operator, never while a realm's factor is due or for
 * an authority; a step-up for a sensitive action (an unlocked session) stays under the flag. It is
 * rate-limited like every emailed code (send limit, 5 guesses, `STEP_UP_LIMIT`), audited
 * (`step_up.confirmed` and `step_up.email_code_used`) and always told to the member (the f4
 * notice; "This wasn't me" in it only while the flag is on).
 *
 * ACA-2769:
 *   - Audited with the way it was proved, ids only: in the active academy's log, and for an
 *     operator (an Ops session, which has no academy) in the operator trail (support's
 *     `recordOperatorStepUp`). A member with neither keeps the `step_up.succeeded` security event.
 *   - Every success replaces the session's token (session-rotation.ts): a token captured before
 *     the step-up never carries it. The answer brings the new one (a cookie, or `set-auth-token`).
 *   - The phone app's access JWT carries `secondFactorAt` (better-auth.ts); the app mints a new JWT
 *     after a step-up, so the proof reaches its requests too (lib/step-up.ts `requireFresh`).
 */

export const STEP_UP_LIMIT = {
  bucket: "step-up-user",
  max: 5,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

/**
 * The emailed code: how long it works, how many may be sent, how many wrong guesses it survives.
 * The resend wait and the send limit are the SEEDS: the numbers in force are the platform settings
 * `identity.stepUp.resendSeconds` and `identity.stepUp.sendLimit` (step-up-policy.ts, ACA-1447).
 */
export const STEP_UP_CODE_TTL_MINUTES = 10;
/** The platform setting `identity.stepUp.codeMinutes` (Ops; default 10, 5 to 15), read once per send. */
const stepUpCodeMinutes = () =>
  platformInteger("identity.stepUp.codeMinutes", STEP_UP_CODE_TTL_MINUTES, { min: 5, max: 15 });
export const STEP_UP_CODE_ATTEMPTS = 5;
/** Asking again within this many seconds sends nothing new (the first mail is on its way). */
export const STEP_UP_CODE_RESEND_SECONDS = 30;
export const STEP_UP_CODE_SEND_LIMIT = {
  bucket: "step-up-code-send",
  max: 3,
  windowMs: 15 * 60_000,
} as const satisfies RateLimitRule;

export const STEP_UP_NO_FACTOR =
  "ask for a code by email, or turn on two-step verification in Settings → Security first";
export const STEP_UP_CODE_ENROLLED =
  "you have an authenticator app or a passkey: confirm with it, or use a backup code";
export const STEP_UP_BAD_CODE = "that code didn't work; try again";
export const STEP_UP_LOCKED =
  "too many wrong codes: codes are paused for 15 minutes; use your passkey or wait";

const TOTP = /^\d{6}$/;

const _sha = (s: string) => createHash("sha256").update(s).digest();
// A keyed hash of the code with the member AND the session in it (a bare SHA-256 of six digits would be
// guessed offline from a leaked cache entry). Without a configured key (local runs, tests) a per-process one.
let localKey: Buffer | null = null;
const hmacKey = (): string | Buffer => {
  const s = authSecret();
  if (s) return s;
  localKey ??= randomBytes(32);
  return localKey;
};
const codeHash = (userId: string, sessionId: string, code: string) =>
  createHmac("sha256", hmacKey()).update(`step-up:${userId}:${sessionId}:${code}`).digest("hex");
const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** `s•••@example.com`: enough to recognise the address, not to learn it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "••••";
  return `${email[0]}•••${email.slice(at)}`;
}

/** LOCAL / TEST ONLY: the last code issued per member (read by tests; absent elsewhere). */
const devCodes = new Map<string, string>();
export function devStepUpCode(userId: string): string | null {
  return isLocal() ? (devCodes.get(userId) ?? null) : null;
}

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? "root";

/** The audit entry (ids and the way only), in the active academy's log; none without an academy. */
async function audit(
  a: ReturnType<typeof caller>,
  action: "step_up.code_sent" | "step_up.confirmed",
  way: string,
  dedupe: string,
) {
  if (!a.tenantID) return;
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "user", id: a.userID, label: way },
    dedupeKey: `${action}:${dedupe}`,
  }).catch(() => undefined);
}

/**
 * A confirmed step-up, audited with the way it was proved (ACA-2769): the active academy's log
 * when there is one, AND the operator trail for an operator's own Ops session (which has no
 * academy: before ACA-2769 an operator's step-up left no audit row). A trail failure is logged,
 * never thrown: the factor was proved and the session already stamped.
 */
export async function auditStepUp(
  a: ReturnType<typeof caller>,
  factor: "totp" | "backup_code" | "email_code" | "passkey",
  confirmedAt: string,
): Promise<void> {
  await audit(a, "step_up.confirmed", factor, `${a.userID}:${confirmedAt}`);
  if (a.operator !== true || a.actingFor || factor === "email_code") return;
  await support.recordOperatorStepUp({ factor }).catch((e: unknown) =>
    warn("operator step-up not in the operator trail", {
      error: e instanceof Error ? e.name : "error",
    }),
  );
}

/** The step-up's answer: when it was proved, and the session's new token (session-rotation.ts). */
export interface StepUpResponse extends RotatedCredential {
  confirmedAt: string;
}

interface StepUpRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A code from the authenticator app, or one of the member's backup codes. */
  code: string;
}

export const stepUp = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up",
    tags: ["personal", "lock-open"],
    sensitive: true,
  },
  async (req: StepUpRequest): Promise<StepUpResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      const sessionId = sessionIdOf(a);
      if (!sessionId)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      const code = req.code.trim();
      if (!code || code.length > 64)
        throw coded.invalidArgument("identity_step_up_bad_code", STEP_UP_BAD_CODE);
      const proved = await idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `stepUp:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: the check is the write. Verifying the code spends it (a backup code is
          // single-use), so it cannot run in front of the helper; a replay is this session's own.
          await hit(signupAttempts, STEP_UP_LIMIT, a.userID);
          const uid = fromPublicId("user", a.userID);
          const row = await db.queryRow<{
            token: string;
            totp: boolean | null;
            passkeys: number;
            codes: number;
          }>`
            SELECT s.token, u."twoFactorEnabled" AS totp,
                   (SELECT count(*)::int FROM passkey p WHERE p."userId" = u.id) AS passkeys,
                   (SELECT count(*)::int FROM backup_codes b
                     WHERE b.user_id = u.id AND b.used_at IS NULL AND NOT b.pending) AS codes
            FROM session s JOIN "user" u ON u.id = s."userId"
            WHERE s.id = ${sessionIdOf(a)} AND s."userId" = ${uid} AND s."expiresAt" > now()`;
          if (!row)
            throw coded.unauthenticated(
              "identity_session_has_ended_sign_in_again",
              "the session has ended; sign in again",
            );
          // The code emailed to the member's own address: never for an operator, never a factor
          // that opens an operator surface, and for a member who has an authenticator app or a
          // passkey only while `identity.emailStepUpForEnrolled` is on (step-up-email-rule.ts).
          const enrolled = row.totp === true || row.passkeys > 0;
          // A backup code proves an enrolled factor (an app or a passkey), never stands alone
          // (ACA-2707: identity's own hashed codes, backup-codes.ts).
          const backupUsable = enrolled && row.codes > 0;
          const codeFactor = row.totp === true || backupUsable;
          // Nor while a realm's second factor is due, nor for an authority principal: the mailbox
          // alone never meets a realm's requirement. A member with no authenticator is told to
          // turn one on (the personal endpoints stay open for that).
          const emailBarred = emailCodeBarred(a);
          if (emailBarred && !codeFactor)
            throw coded.permissionDenied(
              "step_up_authenticator_required",
              STEP_UP_AUTHENTICATOR_REQUIRED,
            );
          // The lock screen's escape (CTO ruling 30 Nov): a passkey-only member unlocking their own
          // locked session, whatever the flag.
          const lockEscape = emailUnlockEscape({
            passkeyOnly: row.passkeys > 0 && row.totp !== true,
            unlocking: a.sessionLocked === true,
          });
          // The flag, read only when it can change the answer (an enrolled member's six digits).
          const forEnrolled =
            TOTP.test(code) &&
            enrolled &&
            !a.operator &&
            !emailBarred &&
            (await emailStepUpGate.read());
          const emailAllowed =
            TOTP.test(code) &&
            emailStepUpAllowed({
              operator: Boolean(a.operator),
              barred: emailBarred,
              enrolled,
              forEnrolled,
              passkeyOnly: row.passkeys > 0 && row.totp !== true,
              unlocking: a.sessionLocked === true,
            });
          const pending = emailAllowed ? await stepUpCodes.get({ user: a.userID }) : null;
          if (pending) {
            // The code dies its own TTL (the setting when it was sent) after it was sent, whatever the guesses: a wrong
            // guess rewrites the entry, and the cache's own expiry would start again with it.
            const expired =
              Date.now() - pending.sentAt >
              (pending.ttlMinutes ?? STEP_UP_CODE_TTL_MINUTES) * 60_000;
            // And only the session that asked for it can use it: another session of the member (a
            // stolen one) neither confirms nor burns it.
            const mine = pending.session === sessionIdOf(a);
            if (expired) await stepUpCodes.delete({ user: a.userID });
            else if (mine) {
              if (sameHash(pending.codeHash, codeHash(a.userID, sessionId, code))) {
                await stepUpCodes.delete({ user: a.userID });
                const at = await stampSecondFactor(sessionId, uid, "email_code");
                await auditStepUp(a, "email_code", at);
                await recordSecurityEvent({
                  action: "step_up.succeeded",
                  actorId: a.userID,
                  realm: a.realm ?? null,
                  details: { factor: "email_code" },
                });
                if (a.sessionLocked)
                  await recordLockEvent(a, "session.unlocked", "email_code", Date.parse(at));
                // ACA-2901 f4: a member with a passkey or an app who used the mailbox instead is
                // told (email + inbox) and it is audited: with identity.emailStepUpForEnrolled on,
                // and always for the lock screen's escape (CTO ruling 30 Nov). "This wasn't me"
                // only while the flag is on. Best effort, never fails the unlock.
                if (
                  emailUnlockNoticeDue({ factor: "email_code", enrolled, forEnrolled, lockEscape })
                )
                  await noteEmailUnlock(a, {
                    at,
                    surface: emailUnlockSurfaceOf(a.sessionLocked),
                    wasntMe: wasntMeLinkDue({ forEnrolled }),
                  });
                return { confirmedAt: at };
              }
              const attempts = pending.attempts + 1;
              if (attempts >= STEP_UP_CODE_ATTEMPTS) await stepUpCodes.delete({ user: a.userID });
              else await stepUpCodes.set({ user: a.userID }, { ...pending, attempts });
            }
            await recordSecurityEvent({
              action: "step_up.failed",
              actorId: a.userID,
              realm: a.realm ?? null,
              details: { factor: "email_code" },
            });
            if (!codeFactor)
              throw coded.permissionDenied("identity_step_up_bad_code", STEP_UP_BAD_CODE);
          }
          if (!codeFactor)
            throw coded.failedPrecondition("identity_step_up_no_factor", STEP_UP_NO_FACTOR);
          // One counter and one lockout for both kinds of code (and the sign-in's TOTP check).
          if (await factorCodesLocked(uid))
            throw coded.resourceExhausted("identity_factor_codes_locked", STEP_UP_LOCKED);
          const headers = new Headers({ authorization: `Bearer ${row.token}` });
          const factor = TOTP.test(code) ? "totp" : "backup_code";
          const ok =
            factor === "totp"
              ? row.totp === true &&
                (await getAuth()
                  .api.verifyTOTP({ headers, body: { code } })
                  .then(
                    () => true,
                    () => false,
                  ))
              : backupUsable && (await consumeBackupCode(uid, code));
          if (!ok) {
            await recordFactorFailure(uid);
            await recordSecurityEvent({
              action: "step_up.failed",
              actorId: a.userID,
              realm: a.realm ?? null,
              details: { factor },
            });
            throw coded.permissionDenied("identity_step_up_bad_code", STEP_UP_BAD_CODE);
          }
          await resetFactorFailures(uid);
          if (factor === "backup_code")
            await recordSecurityEvent({
              action: "backup_code.used",
              actorId: a.userID,
              realm: a.realm ?? null,
              details: { via: "step_up" },
            });
          const confirmedAt = await stampSecondFactor(sessionId, uid, factor);
          await auditStepUp(a, factor, confirmedAt);
          await recordSecurityEvent({
            action: "step_up.succeeded",
            actorId: a.userID,
            realm: a.realm ?? null,
            details: { factor },
          });
          // Unlocking is this same step-up (session-lock.ts): a factor proved after the lock.
          if (a.sessionLocked)
            await recordLockEvent(a, "session.unlocked", factor, Date.parse(confirmedAt));
          return { confirmedAt };
        },
      );
      // A new token for the proved session, outside the replay store (a token is never kept there).
      return { ...proved, ...(await rotateCallerSession(a, "step_up")) };
    }),
);

/**
 * The flag `identity.emailStepUpForEnrolled`, read per call (no cache: a CTO's switch applies at
 * once). Anything but a reading from the store is off: the emailed code for an enrolled member
 * never opens because the flag store could not answer.
 */
export async function readEmailStepUpForEnrolled(): Promise<boolean> {
  try {
    return emailStepUpFlagOn(
      await config.platformCapabilityFlag({ key: EMAIL_STEP_UP_FOR_ENROLLED_FLAG }),
    );
  } catch (e) {
    warn("step-up: the emailed-code flag is unreadable; it reads off", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `read`. */
export const emailStepUpGate: { read: () => Promise<boolean> } = {
  read: readEmailStepUpForEnrolled,
};

/**
 * Whether the emailed code may not be sent or accepted for this caller: a realm's second factor is
 * due on this request, or the principal is an Oversight official (authority). Pure.
 */
export function emailCodeBarred(a: { realmFactorDue?: boolean; principal?: string }): boolean {
  return a.realmFactorDue === true || a.principal === "authority";
}

/**
 * Stamp the session as having proved a factor now, and which one. The label is always replaced:
 * an emailed code must not keep (and so borrow the strength of) the passkey or authenticator label
 * the sign-in left on the row. The proof is also recorded as the prompt's own (ACA-3565,
 * `stepUpProofs`): only such a proof confirms a "Confirm it's you" policy act, bound to the first
 * kind of change that uses it (step-up-claim.action.ts). A record that can't be written is logged:
 * the factor was proved; a policy act then asks again (fail closed).
 */
export async function stampSecondFactor(
  sessionId: string,
  uid: string,
  factor: "totp" | "backup_code" | "email_code" | "passkey",
): Promise<string> {
  const stamped = await db.queryRow<{ at: Date }>`
    UPDATE session SET "secondFactorAt" = now(), "secondFactor" = ${factor}
    WHERE id = ${sessionId} AND "userId" = ${uid}
    RETURNING "secondFactorAt" AS at`;
  if (!stamped)
    throw coded.unauthenticated(
      "identity_session_has_ended_sign_in_again",
      "the session has ended; sign in again",
    );
  const at = new Date(stamped.at);
  await stepUpProofs.set({ session: sessionId }, { at: at.getTime(), factor }).catch((e: unknown) =>
    warn("step-up proof not recorded; policy acts will ask again", {
      error: e instanceof Error ? e.name : "error",
    }),
  );
  return at.toISOString();
}

interface SendStepUpCodeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface SendStepUpCodeResponse {
  /** The member's own address with the middle hidden ("s•••@example.com"). */
  sentTo: string;
  /** How long the code works. */
  expiresInMinutes: number;
  /** Asking again sooner than this sends nothing new. */
  resendAfterSeconds: number;
}

/**
 * `POST /identity/me/step-up/code` — email a 6-digit code to the member's own address, for
 * `stepUp({ code })` to accept for 10 minutes. See the header above for the rules (a member with a
 * factor only while `identity.emailStepUpForEnrolled` is on). An operator is
 * refused (permission_denied: an operator confirms with the authenticator or a passkey), and so is
 * a caller whose realm's second factor is due or who is an authority principal
 * (`step_up_authenticator_required`).
 */
export const sendStepUpCode = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/step-up/code",
    tags: ["personal", "lock-open"],
  },
  async (req: SendStepUpCodeRequest): Promise<SendStepUpCodeResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      if (a.operator)
        throw coded.permissionDenied(
          "identity_step_up_code_not_for_operators",
          "an operator confirms with the authenticator app or a passkey",
        );
      // A realm that requires a second factor is never met by the mailbox (see the header).
      if (emailCodeBarred(a))
        throw coded.permissionDenied(
          "step_up_authenticator_required",
          STEP_UP_AUTHENTICATOR_REQUIRED,
        );
      const sessionId = sessionIdOf(a);
      if (!sessionId)
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `stepUpCode:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const uid = fromPublicId("user", a.userID);
          const user = await db.queryRow<{
            email: string;
            locale: string | null;
            totp: boolean | null;
            passkeys: number;
          }>`
            SELECT u.email, u.locale, u."twoFactorEnabled" AS totp,
                   (SELECT count(*)::int FROM passkey p WHERE p."userId" = u.id) AS passkeys
            FROM session s JOIN "user" u ON u.id = s."userId"
            WHERE s.id = ${sessionIdOf(a)} AND s."userId" = ${uid} AND s."expiresAt" > now()`;
          if (!user)
            throw coded.unauthenticated(
              "identity_session_has_ended_sign_in_again",
              "the session has ended; sign in again",
            );
          const enrolled = user.totp === true || user.passkeys > 0;
          const passkeyOnly = user.passkeys > 0 && user.totp !== true;
          const unlocking = a.sessionLocked === true;
          if (
            !emailStepUpAllowed({
              operator: false,
              barred: false,
              enrolled,
              // The flag is not read for the lock screen's escape (CTO ruling 30 Nov).
              forEnrolled:
                enrolled &&
                !emailUnlockEscape({ passkeyOnly, unlocking }) &&
                (await emailStepUpGate.read()),
              passkeyOnly,
              unlocking,
            })
          )
            throw coded.permissionDenied(
              "identity_step_up_code_not_for_enrolled",
              STEP_UP_CODE_ENROLLED,
            );
          const ttlMinutes = await stepUpCodeMinutes();
          const policy = await stepUpPolicy();
          const answer: SendStepUpCodeResponse = {
            sentTo: maskEmail(user.email),
            expiresInMinutes: ttlMinutes,
            resendAfterSeconds: policy.resendSeconds,
          };
          const live = await stepUpCodes.get({ user: a.userID });
          // Asking again at once sends nothing new, but only for the session the mail is bound to.
          if (
            live &&
            live.session === sessionIdOf(a) &&
            Date.now() - live.sentAt < policy.resendSeconds * 1000
          )
            // The mail on its way keeps the time it was sent with.
            return { ...answer, expiresInMinutes: live.ttlMinutes ?? STEP_UP_CODE_TTL_MINUTES };
          // One live code per member, and only the session that asked can replace it while it lives: another
          // session (a stolen one) must not overwrite the legitimate session's code and spend the member's
          // send allowance.
          if (
            live &&
            live.session !== sessionIdOf(a) &&
            Date.now() - live.sentAt <= (live.ttlMinutes ?? STEP_UP_CODE_TTL_MINUTES) * 60_000
          )
            throw coded.permissionDenied(
              "identity_step_up_code_waiting_elsewhere",
              "a code was already sent for another session of yours: use it there, or wait until it expires",
            );
          await hit(
            signupAttempts,
            { ...STEP_UP_CODE_SEND_LIMIT, max: policy.sendLimit },
            a.userID,
          );
          const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
          const sentAt = Date.now();
          await stepUpCodes.set(
            { user: a.userID },
            {
              codeHash: codeHash(a.userID, sessionId, code),
              attempts: 0,
              sentAt,
              session: sessionId,
              ttlMinutes,
            },
          );
          if (isLocal()) devCodes.set(a.userID, code);
          await sendAuthEmail({
            kind: "step_up_code",
            to: user.email,
            code,
            expiresInMinutes: ttlMinutes,
            dedupe: `${a.userID}:${sentAt}`,
            locale: user.locale,
          });
          await audit(a, "step_up.code_sent", "email", `${a.userID}:${sentAt}`);
          return answer;
        },
      );
    }),
);

/**
 * `POST /identity/me/operator-session/lock` — lock this session's operator authority now (the
 * Ops app calls it when its idle timer fires, and from "Lock" in its menu). Until the session
 * proves a second factor again (step-up above, or a passkey sign-in), every operator surface
 * refuses it (`AuthData.operatorSession.state = "idle"`, operator-session.ts); the account's
 * member use is untouched. Anyone may lock their own session; for a non-operator it changes
 * nothing. Naturally idempotent (the key is accepted so the write hooks stay uniform).
 *
 * The member session lock (session-lock.ts) is written beside it, so while Ops shows its lock screen
 * the server refuses this session everything but the `lock-open` endpoints (`session_locked`),
 * not only the operator routes. The same step-up lifts both.
 */
export const lockOperatorAuthority = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/operator-session/lock",
    tags: ["lock-open"],
  },
  async (req: {
    idempotencyKey?: Header<"Idempotency-Key">;
    /** Why: `manual` (the default) or `idle`. */
    reason?: string;
  }): Promise<{ locked: boolean }> =>
    guard(async () => {
      const a = caller();
      const sessionId = sessionIdOf(a);
      if (a.actingFor || !sessionId) return { locked: false };
      await lockOperatorSession(sessionId);
      const at = await lockMemberSession(sessionId, a.secondFactorAt);
      await recordLockEvent(a, "session.locked", lockReasonOf(req.reason), at);
      return { locked: true };
    }),
);
