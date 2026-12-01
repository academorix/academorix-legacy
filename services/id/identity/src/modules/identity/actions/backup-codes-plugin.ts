import { toPublicId } from "@academorix/db";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { expireCookie, setSessionCookie } from "better-auth/cookies";

import { recordAccountChange } from "./account-change";
import { enrolAllowed, firstEnrolmentProved, regenerateAllowed } from "./backup-code-rule";
import {
  consumeBackupCode,
  factorCodesLocked,
  issueBackupCodes,
  recordFactorFailure,
  resetFactorFailures,
} from "./backup-codes";
import { db } from "../../../database/database";
import { operatorInviteOpen, requestSessionRows } from "./member-factor-guard";
import { noteTotpTurningOn, settleFactorOn, usableRecoveryFor } from "./operator-recovery-store";
import { forgetOperatorEnrolment } from "../../operator/services/operator-session.service";
import { sessionRows } from "../../operator/services/operator-sign-in.service";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";

/*
 * Backup codes on Better Auth's own routes (ACA-2707). Better Auth keeps backup codes encrypted
 * (reversible); identity keeps them hashed in its own table (backup-codes.ts), so every Better Auth
 * route that makes, shows or accepts one is answered here instead, with the same answer shape, so
 * the console, the app and Ops keep their calls:
 *
 *   /two-factor/generate-backup-codes   ten new codes, only for a session that proved a second
 *                                        factor (authenticator, backup code or passkey) in the last
 *                                        few minutes; a password alone is not enough. ACA-2764:
 *                                        every account with a passkey or an app may; the new set
 *                                        voids every earlier code, the person gets the
 *                                        backup_codes_regenerated email and it is recorded as
 *                                        `backup_codes.regenerated` (a count, never a code)
 *   /two-factor/view-backup-codes       never (server-only in Better Auth 1.7; listed so a release
 *                                        that exposes it is closed): codes are shown once
 *   /two-factor/verify-backup-code      the sign-in's second step (after a password, in the
 *                                        challenge Better Auth set): one of OUR codes, spent
 *                                        atomically, counted against the same lockout as the
 *                                        authenticator's codes. Signed in, use the step-up instead.
 *
 *   /two-factor/enable, /passkey/generate-register-options, /passkey/verify-registration
 *        An account that already has a second factor adds or re-keys one only from a session that
 *        proved one in the last few minutes (as making new codes asks: an enrolment ends with new
 *        codes), or the next sign-in after an approved operator recovery. A magic link, a
 *        password, the emailed code or any other proof of the mailbox alone never enrols a factor
 *        on an account that has one (threat model A: someone holding the inbox).
 *        An account with NO factor adds its first one only from a session with a fresh standard
 *        proof (the code emailed to the member's own address counts), or an operator inside the
 *        roster's invite window, or after an approved recovery (ACA-2769 D1): a stolen session
 *        alone never plants a passkey or an authenticator it could then step up with.
 *        The answer of `/two-factor/enable` carries ten codes, PENDING: the authenticator is not
 *        on yet (Better Auth stores it unverified), so they prove nothing and the account's saved
 *        codes stay. Its first code (`/two-factor/verify-totp`) turns it on and makes them the
 *        account's codes. A passkey is on from `/passkey/verify-registration`, whose answer
 *        carries new codes when the account has none left or enrolled it through recovery.
 *        Enrolment therefore cannot finish without the codes being issued, and Ops shows them
 *        before the gate opens. Either way any approved operator recovery is spent then, by the
 *        account (not by the request's session, which the authenticator's first code replaces).
 *
 *        ACA-2707 D4: the request that turns a factor on spends the recovery, records
 *        `operator_recovery.used` and makes the account's codes in ONE transaction
 *        (operator-recovery-store.ts `settleFactorOn`; two at once: exactly one spends). For an
 *        authenticator, "turned on" is THIS request finding two-step off (noted before the route)
 *        and leaving it on, never "pending codes exist": a set-up whose pending codes are gone (an
 *        older set-up) still ends with new codes, in the first code's answer.
 *
 * Better Auth's twoFactor is configured to make no codes of its own (better-auth.ts), and its older
 * stored codes are never accepted: the routes above never reach its handlers.
 */

const ENROL_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

/** The two-factor challenge cookie Better Auth sets after a password (its TWO_FACTOR_COOKIE_NAME). */
const TWO_FACTOR_COOKIE = "two_factor";
/** Tries per challenge, as Better Auth's own verify routes allow. */
const CHALLENGE_ATTEMPTS = 5;

interface SessionFacts {
  id: string;
  userId: string;
  createdAt: Date;
  secondFactor: string | null;
  secondFactorAt: Date | null;
  impersonationId: string | null;
}

const factsOf = (sessionId: string) =>
  db.queryRow<SessionFacts>`
    SELECT id, "userId", "createdAt", "secondFactor", "secondFactorAt", "impersonationId"
    FROM session WHERE id = ${sessionId} AND "expiresAt" > now()`;

/**
 * For an AFTER-hook only: the session the route ran on. By then Better Auth has swapped a Bearer
 * token in for the cookie, so the library's own lookup sees it.
 */
async function sessionFacts(ctx: GenericEndpointContext): Promise<SessionFacts | null> {
  const s = ctx.context.session ?? (await getSessionFromCtx(ctx).catch(() => null));
  if (!s?.session.id) return null;
  return factsOf(s.session.id);
}

/**
 * For a BEFORE-hook: every live session the request names, the signed cookie AND a Bearer token
 * (`sessionRows`, strict: a lookup that fails refuses). A before-hook runs before Better Auth swaps
 * the Bearer token in, so the library's own lookup answers "no session" for the app's requests and a
 * guard reading only that would let them through (22d r6: `enable` and `generate-register-options`
 * answered 200 to a Bearer session that proved no factor).
 */
async function requestSessions(ctx: GenericEndpointContext): Promise<SessionFacts[]> {
  const out: SessionFacts[] = [];
  for (const r of await sessionRows(ctx)) {
    const f = await factsOf(r.id);
    if (f) out.push(f);
  }
  return out;
}

/**
 * The account a successful route answered for, for an after-hook: the session the route made (an
 * authenticator's first code replaces the request's session, and the old row is deleted), else the
 * session it ran on. Never the old session row's facts: after a replacement that row is gone
 * (ACA-2707 D2).
 */
async function answeredUserOf(ctx: GenericEndpointContext): Promise<string | null> {
  const made = ctx.context.newSession?.user.id;
  if (typeof made === "string" && made.length > 0) return made;
  const ran =
    ctx.context.session?.user.id ?? (await getSessionFromCtx(ctx).catch(() => null))?.user.id;
  return typeof ran === "string" && ran.length > 0 ? ran : null;
}

async function enrolledFactors(userUuid: string): Promise<{ passkeys: number; totp: boolean }> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return { passkeys: row?.passkeys ?? 0, totp: row?.totp === true };
}

const secondFactorRequired = () =>
  new APIError("FORBIDDEN", {
    code: "SECOND_FACTOR_REQUIRED",
    message: "confirm it's you first with your authenticator, a backup code or your passkey",
  });

/** The same refusal for an account with no factor yet: the emailed code is its way to confirm. */
const firstFactorConfirmRequired = () =>
  new APIError("FORBIDDEN", {
    code: "SECOND_FACTOR_REQUIRED",
    message: "confirm it's you first with the code we email you",
  });

const invalidChallenge = () =>
  new APIError("UNAUTHORIZED", {
    code: "INVALID_TWO_FACTOR_COOKIE",
    message: "Invalid two factor cookie",
  });

/** Whether an after-hook's answer is a success (not an error the route returned). */
const succeeded = (returned: unknown): returned is Record<string, unknown> =>
  returned !== null &&
  typeof returned === "object" &&
  !(returned instanceof Error) &&
  Reflect.get(returned, "status") !== 400;

function bodyCode(ctx: GenericEndpointContext): string {
  const body: unknown = ctx.body;
  if (body === null || typeof body !== "object") return "";
  const code: unknown = Reflect.get(body, "code");
  return typeof code === "string" ? code.slice(0, 64) : "";
}

/** The sign-in's second step with a backup code: Better Auth's flow, our codes. */
async function verifyBackupCodeAtSignIn(ctx: GenericEndpointContext) {
  const cookie = ctx.context.createAuthCookie(TWO_FACTOR_COOKIE);
  const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!challenge) throw invalidChallenge();
  const pending = await ctx.context.internalAdapter.findVerificationValue(challenge);
  if (!pending) throw invalidChallenge();
  const user = await ctx.context.internalAdapter.findUserById(pending.value);
  if (!user) throw invalidChallenge();
  if (await factorCodesLocked(user.id))
    throw new APIError("TOO_MANY_REQUESTS", {
      code: "ACCOUNT_TEMPORARILY_LOCKED",
      message:
        "Too many failed verification attempts. Your account is temporarily locked. Please try again later.",
    });
  // The challenge's own tries (Better Auth's `2fa-attempts-<challenge>` record).
  const attemptsKey = `2fa-attempts-${challenge}`;
  const attempt = await ctx.context.internalAdapter
    .consumeVerificationValue(attemptsKey)
    .catch(() => null);
  if (!attempt) throw invalidChallenge();
  const tried = Number(attempt.value);
  const attempts = Number.isInteger(tried) && tried >= 0 ? tried : CHALLENGE_ATTEMPTS;
  if (attempts >= CHALLENGE_ATTEMPTS) {
    await ctx.context.internalAdapter.consumeVerificationValue(challenge).catch(() => null);
    expireCookie(ctx, cookie);
    throw new APIError("BAD_REQUEST", {
      code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
      message: "Too many attempts. Please request a new code.",
    });
  }
  const rearm = (count: number) =>
    ctx.context.internalAdapter
      .createVerificationValue({
        value: String(count),
        identifier: attemptsKey,
        expiresAt: pending.expiresAt,
      })
      .catch(() => undefined);
  if (!(await consumeBackupCode(user.id, bodyCode(ctx)))) {
    await rearm(attempts + 1);
    await recordFactorFailure(user.id);
    await recordSecurityEvent({
      action: "sign_in.refused",
      actorId: toPublicId("user", user.id),
      details: { reason: "backup_code" },
    });
    throw new APIError("UNAUTHORIZED", {
      code: "INVALID_BACKUP_CODE",
      message: "Invalid backup code",
    });
  }
  await resetFactorFailures(user.id);
  const consumed = await ctx.context.internalAdapter.consumeVerificationValue(challenge);
  if (!consumed || consumed.value !== user.id) {
    expireCookie(ctx, cookie);
    throw invalidChallenge();
  }
  const dontRemember = await ctx.getSignedCookie(
    ctx.context.authCookies.dontRememberToken.name,
    ctx.context.secret,
  );
  const session = await ctx.context.internalAdapter.createSession(user.id, !!dontRemember);
  if (!session)
    throw new APIError("INTERNAL_SERVER_ERROR", {
      code: "FAILED_TO_CREATE_SESSION",
      message: "failed to create session",
    });
  // The session hook stamps the factor from the path too (second-factor.ts); this makes it certain.
  await db.exec`
    UPDATE session SET "secondFactor" = 'backup_code', "secondFactorAt" = now()
    WHERE id = ${session.id}`;
  await setSessionCookie(ctx, { session, user });
  expireCookie(ctx, cookie);
  await recordSecurityEvent({
    action: "backup_code.used",
    actorId: toPublicId("user", user.id),
    details: { via: "sign_in" },
  });
  // A trusted device is never set from a backup code: it is the way in when the usual factor is lost.
  return ctx.json({
    token: session.token,
    user: {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      name: user.name,
      image: user.image ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  });
}

/**
 * ACA-2772: what turning a factor on leaves behind, told through the one account-event table
 * (account-change.ts): the authenticator app turned on (THIS request turned it on: `settleFactorOn`
 * answered), and an approved operator recovery finished (the factor that spent it). A passkey's own
 * "added" is told by security-hooks.ts. Keys: the recovery requests spent, or the account and the
 * minute (an authenticator is turned on once between two turn-offs).
 */
async function tellFactorOn(userUuid: string, factor: "totp" | "passkey", recovered: string[]) {
  if (factor === "totp")
    await recordAccountChange({
      event: "totp.enabled",
      userUuid,
      dedupe: `totp-on:${Math.floor(Date.now() / 60_000)}`,
      details: { via: "two-factor.verify-totp" },
    });
  if (recovered.length > 0)
    await recordAccountChange({
      event: "recovery.finished",
      userUuid,
      dedupe: `recovered:${[...recovered].sort().join(",")}`,
      details: { via: factor === "totp" ? "enrol_totp" : "enrol_passkey", count: recovered.length },
    });
}

export function backupCodesPlugin() {
  return {
    id: "academorix-backup-codes",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/two-factor/view-backup-codes",
          handler: createAuthMiddleware(async () => {
            throw new APIError("FORBIDDEN", {
              code: "BACKUP_CODES_SHOWN_ONCE",
              message: "backup codes are shown once; make new ones if you lost them",
            });
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/two-factor/generate-backup-codes",
          handler: createAuthMiddleware(async (ctx) => {
            // Every session the request names (cookie and Bearer) is judged; they must all be the
            // same account's, and each must have proved a factor in the fresh window.
            const sessions = await requestSessions(ctx);
            const [s] = sessions;
            if (!s)
              throw new APIError("UNAUTHORIZED", { code: "UNAUTHORIZED", message: "sign in" });
            if (sessions.some((x) => x.userId !== s.userId)) throw secondFactorRequired();
            const f = await enrolledFactors(s.userId);
            if (f.passkeys === 0 && !f.totp)
              throw new APIError("BAD_REQUEST", {
                code: "NO_SECOND_FACTOR",
                message: "turn on a passkey or an authenticator app first",
              });
            // 22d r6: every session the request names (cookie and Bearer) must have proved a factor.
            const now = Date.now();
            if (!sessions.every((x) => regenerateAllowed({ ...x, now })))
              throw secondFactorRequired();
            // ACA-2764: the new set replaces every earlier code (used, unused or pending) in one
            // transaction. Its security event stays; the email comes from the account-change table.
            const codes = await issueBackupCodes(s.userId);
            forgetOperatorEnrolment(s.userId);
            await recordSecurityEvent({
              action: "backup_codes.regenerated",
              actorId: toPublicId("user", s.userId),
              details: { count: codes.length },
            });
            // ACA-2772: the event (`backup_codes.issued`, via regenerate), the audit lines, the
            // security email and the operator trail. Each regeneration is its own change (new codes
            // every time), keyed by when it was made. Never a code: they go only into the answer.
            await recordAccountChange({
              event: "backup_codes.regenerated",
              userUuid: s.userId,
              dedupe: `regenerate:${s.id}:${Date.now()}`,
              details: { via: "regenerate", count: codes.length },
            });
            return ctx.json({ status: true, backupCodes: codes });
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/two-factor/verify-backup-code",
          handler: createAuthMiddleware(async (ctx) => {
            // Signed in: the step-up (POST /identity/me/step-up) proves a backup code on a session.
            if ((await requestSessions(ctx)).length > 0)
              throw new APIError("BAD_REQUEST", {
                code: "USE_STEP_UP",
                message: "confirm it's you with the backup code instead",
              });
            return verifyBackupCodeAtSignIn(ctx);
          }),
        },
        {
          // ACA-2707 D4: note, for every session the request names, that two-step is off and a
          // set-up waits, so the after-hook knows THIS request turned it on (Better Auth replaces
          // the session and marks the set-up verified, so nothing afterwards shows the state before).
          // Every session: the Bearer one is swapped in only after the before-hooks.
          matcher: (ctx) => ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            for (const s of await sessionRows(ctx)) await noteTotpTurningOn(s.userId);
          }),
        },
        {
          // ACA-2769 (the ACA-2437 review): EVERY session the request names is judged, the cookie
          // and a Bearer header alike, since the bearer plugin swaps the header's session in after
          // the hooks and the registration routes act on that one.
          matcher: (ctx) => ENROL_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const sessions = await requestSessionRows(ctx);
            // None: Better Auth answers "no session" itself.
            for (const s of sessions) {
              if (s.impersonationId) throw secondFactorRequired();
              const now = Date.now();
              const f = await enrolledFactors(s.userId);
              const hasFactor = f.passkeys > 0 || f.totp;
              const recovery = !!(await usableRecoveryFor(s.userId, s.createdAt));
              // ACA-2769 D1: a first factor needs a fresh standard proof; an operator, who never
              // gets the emailed code, rides the roster's invite window (read only when needed).
              const invited =
                !hasFactor && !recovery && !firstEnrolmentProved({ ...s, now })
                  ? await operatorInviteOpen(s.userId, now)
                  : false;
              const allowed = enrolAllowed({ hasFactor, session: s, recovery, invited, now });
              if (!allowed) throw hasFactor ? secondFactorRequired() : firstFactorConfirmRequired();
            }
          }),
        },
      ],
      after: [
        {
          // ACA-2764: a factor removed or two-step turned off may leave an operator below the
          // enrolment floor; forget this process's cached answer so the next request re-counts.
          matcher: (ctx) =>
            ctx.path === "/passkey/delete-passkey" || ctx.path === "/two-factor/disable",
          handler: createAuthMiddleware(async (ctx) => {
            const userUuid = await answeredUserOf(ctx);
            if (userUuid) forgetOperatorEnrolment(userUuid);
          }),
        },
        {
          // Starting an authenticator set-up turns nothing on (Better Auth stores the secret
          // unverified), so its codes are PENDING: shown now, saved before the first code, usable
          // only once that first code turns the app on (below). A set-up alone therefore never
          // makes a code that proves anything (ACA-2707 D1) and never wipes the codes the person
          // already saved (D3). An approved recovery is not spent here: the first code still needs it.
          matcher: (ctx) => ctx.path === "/two-factor/enable",
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (!succeeded(returned)) return;
            const s = await sessionFacts(ctx);
            if (!s) return;
            const codes = await issueBackupCodes(s.userId, { pending: true });
            return ctx.json({ ...returned, backupCodes: codes });
          }),
        },
        {
          // The authenticator's first code turns it on (ACA-2707 D4): keyed on THIS request having
          // turned two-step on (noted as off before the route, on now), never on pending rows. In
          // one transaction: any approved recovery is spent and recorded, and the set-up's pending
          // codes become the account's codes, or, with none pending (an older set-up), ten new
          // codes are made and go into this answer. Keyed by the ACCOUNT the route answered for:
          // turning two-step on makes Better Auth replace the request's session (D2).
          matcher: (ctx) => ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (!succeeded(returned)) return;
            const userUuid = await answeredUserOf(ctx);
            if (!userUuid) return;
            const settled = await settleFactorOn(userUuid, "totp");
            forgetOperatorEnrolment(userUuid);
            // A settlement means THIS request turned the authenticator on (ACA-2772: told once).
            if (settled) await tellFactorOn(userUuid, "totp", settled.recovered);
            if (!settled?.codes) return; // nothing enrolled, or the set-up's codes were shown already
            return ctx.json({ ...returned, backupCodes: settled.codes });
          }),
        },
        {
          // A passkey is on from its registration: in one transaction any approved recovery is
          // spent (by account) and recorded, and new codes are made, carried by this answer, when
          // the account has none left or it came in through recovery.
          matcher: (ctx) => ctx.path === "/passkey/verify-registration",
          handler: createAuthMiddleware(async (ctx) => {
            const returned: unknown = ctx.context.returned;
            if (!succeeded(returned)) return;
            const userUuid = await answeredUserOf(ctx);
            if (!userUuid) return;
            const settled = await settleFactorOn(userUuid, "passkey");
            forgetOperatorEnrolment(userUuid);
            if (settled) await tellFactorOn(userUuid, "passkey", settled.recovered);
            if (!settled?.codes) return;
            return ctx.json({ ...returned, backupCodes: settled.codes });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
