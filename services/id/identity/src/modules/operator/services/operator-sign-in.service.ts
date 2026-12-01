import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
  APIError as AuthAPIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";
import { config, support } from "~encore/clients";
import * as z from "zod";

import { OPERATOR_SIGN_IN_FLAG } from "#lib/operator-sign-in-flag";
import { OPERATOR_FACTORS } from "#lib/support-access";
import {
  consume,
  limitNetworkOf,
  RATE_LIMITED,
  type RateLimitKey,
  type RateLimitRule,
} from "#lib/rate-limit";
import { db } from "../../../infra/database";
import {
  failureCode,
  holdToFloor,
  raceToFloor,
} from "../../identity/functions/equal-timing.function";
import { recoveryCovers } from "../../identity/actions/operator-recovery-rule";
import { usableRecoveryFor } from "../../identity/actions/operator-recovery-store";
import { sendAuthEmail } from "../../identity/services/mailer.service";
import { authSecret } from "../../identity/services/secrets.service";
import { CODE_SIGN_IN_PATH } from "../../sign_in/functions/sign-in-code-rule.function";
import {
  codeHash,
  same,
  sha256,
  verifyEmailCode,
} from "../../identity/functions/verify-email-code.function";

/*
 * Passwordless sign-in to Ops (owner decision 2026-11-13: "link or manual code"; no password in
 * Ops). Three Better Auth plugin routes, so the answer can set the normal session cookie, plus
 * the two rules that keep an inbox from being enough:
 *
 *   POST /auth/operator-sign-in/request  { email, challenge, locale? }
 *        Always the same answer, after the same time, whoever the address belongs to. Only an
 *        account on the operator roster gets a row and an email. The email carries a one-time
 *        link (`<ops>/sign-in/link#t=<token>`: the token rides in the fragment, which a browser
 *        never sends to a server, a log or a Referer) and a six-digit code. Both live ten
 *        minutes, work once, and belong to one request row; a new request voids the earlier
 *        ones. `challenge` is the SHA-256 of a verifier the asking browser keeps: the row can be
 *        used only from that browser.
 *   POST /auth/operator-sign-in/link     { token, verifier }
 *   POST /auth/operator-sign-in/code     { email, code, verifier }
 *        Either consumes the row (so the other stops working) and creates a session. Five wrong
 *        tries void the row. A link opened in another browser has no verifier: the page says so
 *        and points to the code, which is typed into the tab that asked.
 *
 *   The session has NO second factor (`secondFactorForPath` knows none of these paths), so it
 *   carries no operator authority until a passkey, an authenticator code or a backup code is
 *   proved (platform/service-kit/support-access.ts). An email link is never a factor.
 *
 *   Enrolment (`operatorEnrolmentGuard`): an operator's account may add a passkey or turn on
 *   two-step verification only when (a) this session already proved a second factor, or (b) the
 *   account has no factor at all AND its roster entry is "invited, not yet enrolled" (set by an
 *   operator with `roster` when they invite or reset; seven days). So someone who only controls
 *   the inbox of an established operator cannot enrol a factor of their own.
 *
 *   The first authenticator code (`/two-factor/verify-totp` while two-step is off) is judged like
 *   enrolment too, and `get-totp-uri` is an enrolment route: a set-up started inside an invite
 *   window cannot be read back or finished after it lapsed.
 *
 *   An approved operator recovery (ACA-2707) counts only on `RECOVERY_ENROL_PATHS`
 *   (operator-recovery-rule.ts: `/two-factor/enable`, which makes a NEW secret, and the passkey
 *   registration routes) and on the first code of that new set-up. Never on `get-totp-uri`, which
 *   returns the account's EXISTING secret, nor on any route that re-keys, turns off or removes a
 *   factor or changes the account (`recoveryCovers`, deny by default).
 *
 *   Factor-bound routes (`FACTOR_BOUND_PATHS`, ACA-2432): two-factor runs with
 *   `allowPasswordless`, so for an account with no password the routes that reveal or replace
 *   a factor (the TOTP secret, backup codes, turning it off or re-keying it) need only a session,
 *   and adding or removing a passkey never needed more. For operators and accounts with no
 *   password, an account that already HAS a factor is refused them unless this session proved
 *   one; an account with no factor still enrols with no password (turning two-step on needs a
 *   fresh session, and, by SI-3 below, the roster and the flag). A member with a password keeps
 *   Better Auth's password check, unchanged.
 *
 *   Account routes (`ACCOUNT_CHANGE_PATHS`, ACA-2438): signing the operator out elsewhere, changing
 *   the address or profile, linking or unlinking a sign-in, attaching a phone number and deleting
 *   the account need, for an operator, the enrolment answer (`enrolmentDecisionFor`): a session
 *   that proved a factor, or an invited operator with no factor yet. Members are not affected;
 *   signing out stays open. `POST /identity/me/deletion` asks an operator for a proven factor too.
 *
 *   Every refusing guard judges every session a request names (`sessionRows`, ACA-2438): the
 *   cookie session the library verified AND the session a correctly signed Bearer header names. The
 *   bearer plugin swaps the Bearer session in after the before-hooks, and a route that re-reads its
 *   session (`sensitiveSessionMiddleware`, e.g. `/two-factor/disable`) acts on that one, so a
 *   member's own cookie must not vouch for an operator's email-only Bearer session.
 *
 *   Upgrade after enrolment (ACA-2432): nothing here writes a session's second factor. Turning
 *   two-step on with its first code (`/two-factor/verify-totp` while it was off) makes Better Auth
 *   replace the session, and the session hook records "totp" on the new one (second-factor.ts):
 *   only the request that turned it on does that. A code for an authenticator that was already
 *   on upgrades nothing (that is `/identity/me/step-up`, a destructive-action check). A passkey
 *   REGISTRATION upgrades nothing either: it is an attestation of a new key, not a proof with
 *   one, so the page follows it with a real assertion (`/passkey/verify-authentication`, checked
 *   by Better Auth against the stored public key and a fresh challenge; the session hook records
 *   "passkey"). Either way the operator goes straight to Ops, with no sign-out round trip.
 *
 *   The flag (ACA-777): all of this sits behind the platform flag `identity.operatorSignIn`, ON in
 *   every environment from day 1 (owner rule 20 Nov, ACA-1976) with a platform kill switch, read per
 *   request (a Better Auth plugin is built once at boot). Only a reading from the flag store counts as on; an unreadable store reads "unknown"
 *   and is never remembered. Off (or unknown): the three routes answer not_found and make no row and
 *   no email, Ops keeps its password sign-in and reset (no OPS_IS_PASSWORDLESS), and support refuses
 *   `inviteOperator`. The enrolment, factor-bound and account guards below only REFUSE, so they stay
 *   on whatever the flag says.
 *
 *   Passwordless two-step (verdict SI-3, lead and owner 18 Nov): `allowPasswordless` lets an
 *   account with no password reach the two-factor routes with a session alone. Only an account on
 *   the Ops roster may, and only while the flag is on (`passwordlessFactorAllowed`); every other
 *   account with no password is refused them (OPERATOR_PASSWORDLESS_ROSTER_ONLY) and sets a
 *   password first. A platform rule only, never an academy setting. Accounts with a password keep
 *   Better Auth's password check, unchanged.
 *
 *   Session lookups in the refusing guards are strict (ACA-777): the library's own lookup answers
 *   "no session" when its store fails, which a guard would take for "nothing to refuse", while the
 *   route's own lookup may then work. The guards read the signed cookie themselves and a lookup that
 *   throws refuses (OPERATOR_SESSION_LOOKUP_FAILED). Two different sessions on one request (a cookie
 *   and a Bearer header, verdict F60) are both judged (`sessionRows`).
 *
 * Limits (shared cache, hashed keys): requests 1 per 45 s and 5 per 15 min per address and
 * network, 20 per 15 min per network; link and code attempts 10 per 15 min per address and
 * network and 30 per network (a network is an IPv4 address or an IPv6 /64; ACA-1039, CN-7/CN-8).
 * The attempt limits fail closed when the cache cannot count; the request limits fail open.
 * Nothing here logs an address (only its domain), a token, a code or a link.
 */

export const OPERATOR_LINK_TTL_MS = 10 * 60_000;
export const OPERATOR_RESEND_SECONDS = 45;
export const OPERATOR_CODE_MAX_ATTEMPTS = 5;
// Every request and every typed-code attempt answers no sooner than ANSWER_FLOOR_MS (equal-timing.ts), whoever the
// address belongs to.
/** Live (unused, unexpired) requests kept per account: the newest ones; older ones are voided. */
export const OPERATOR_LIVE_ROWS = 20;

const MIN = 60_000;
/*
 * The limits are counted per ADDRESS AND NETWORK, not per address alone (lead rulings CN-7 and CN-8): a stranger who
 * posts requests or wrong codes for an operator's address from their own network must not use up the operator's
 * allowance, or anyone could lock an operator out of Ops. `requestEmail`, `attemptEmail` and `cooldown` are keyed by
 * `operatorLimitKey(email, ip)`; the network is the caller's /64 for IPv6 and the IPv4 address under an IPv4-mapped
 * one (`limitNetworkOf`), so rotating inside a /64 gains nothing. NOTHING is counted per address across networks:
 * such a cap is itself a lockout a stranger can fill from two networks (readers' must-fix, 20 Nov), so the mail one
 * address can be sent is bounded only by the per-network caps. Nothing else is removed: a wrong code is still counted
 * per code (the row's own OPERATOR_CODE_MAX_ATTEMPTS, so guessing a code is bounded wherever it comes from) and a
 * network is still capped (`requestIp`, `attemptIp`).
 */
export const OPERATOR_SIGN_IN_LIMITS = {
  cooldown: { bucket: "ops-signin-cooldown", max: 1, windowMs: OPERATOR_RESEND_SECONDS * 1000 },
  requestEmail: { bucket: "ops-signin-request-email", max: 5, windowMs: 15 * MIN },
  requestIp: { bucket: "ops-signin-request-ip", max: 20, windowMs: 15 * MIN },
  attemptEmail: { bucket: "ops-signin-attempt-email", max: 10, windowMs: 15 * MIN },
  attemptIp: { bucket: "ops-signin-attempt-ip", max: 30, windowMs: 15 * MIN },
} as const satisfies Record<string, RateLimitRule>;

/** The limits that refuse while the shared cache cannot count (`take` in the plugin). */
const FAIL_CLOSED_RULES: ReadonlySet<RateLimitRule> = new Set([
  OPERATOR_SIGN_IN_LIMITS.attemptEmail,
  OPERATOR_SIGN_IN_LIMITS.attemptIp,
]);

/**
 * The key of the code's hash (verify-email-code.ts `codeHash`): the Better Auth secret. Six digits
 * are only a million values, so a plain or merely salted SHA-256 would give the code back in
 * seconds to anyone who read the table (ID-D12 follow-ups 13, 108; the typed console code is kept
 * the same way, sign-in-code.ts). A row written before this change no longer matches: it lived ten
 * minutes, and the operator asks again.
 */
const codeKey = () => authSecret() ?? "academorix-local-operator-code-key";

/** The counter key of one address from one network ("unknown" network: the address alone, as before). */
export const operatorLimitKey = (email: string, ip: string): string =>
  // Network first: the shared counter's Worker-egress rule reads the part before the first `|` as the address.
  ip === "unknown" ? email : `${limitNetworkOf(ip)}|${email}`;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A SHA-256 in base64url: what the browser sends as its challenge. */
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export type OperatorSignInRefusal = "invalid" | "other_browser" | "void";

interface Row {
  id: string;
  user_id: string;
  code_hash: string;
  challenge: string;
  attempts: number;
}

/** A successful flag read is reused for this long, so the sign-in path is not one config call per request. */
const FLAG_CACHE_MS = 5_000;
let flagCache: { on: boolean; at: number } | null = null;

/** What a read of the flag found: on, off, or "unknown" when the flag store could not be read. */
export type OperatorSignInReading = boolean | "unknown";

/**
 * Pure: the reading of one config answer. The config endpoint does not throw when its store is
 * unreadable: it answers the catalogue default with source "defaults". Only an answer from the
 * store is a reading; anything else is unknown, whatever `on` says.
 */
export function flagReadingOf(answer: { on: boolean; source: string }): OperatorSignInReading {
  return answer.source === "store" ? answer.on : "unknown";
}

/** Forget the remembered reading (tests). */
export function resetOperatorSignInFlagCache(): void {
  flagCache = null;
}

/**
 * Whether passwordless Ops sign-in is switched on (platform flag `identity.operatorSignIn`, OFF
 * everywhere), read per call. Everything that GRANTS acts only on `true`, so "unknown" stays dark.
 */
export async function readOperatorSignInFlag(): Promise<OperatorSignInReading> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const reading = flagReadingOf(
      await config.platformCapabilityFlag({ key: OPERATOR_SIGN_IN_FLAG }),
    );
    if (reading === "unknown") {
      warn("operator sign-in: the flag store answered with its defaults; the feature stays dark");
      return "unknown";
    }
    // Only a reading from the store is remembered; an unreadable flag is never cached.
    flagCache = { on: reading, at: Date.now() };
    return reading;
  } catch (e) {
    warn("operator sign-in: flag unreadable; the feature stays dark", {
      error: e instanceof Error ? e.message : String(e),
    });
    return "unknown";
  }
}

/** Where the flag is read; a test switches the feature on in its own process by replacing `read`. */
export const operatorSignInGate: { read: () => Promise<OperatorSignInReading> } = {
  read: readOperatorSignInFlag,
};

/** True only when the flag was read and is on (an unreadable flag is not on). */
export const operatorSignInEnabled = async (): Promise<boolean> =>
  (await operatorSignInGate.read()) === true;

/** The answer of the three routes while the flag is off: as if they did not exist. */
const notThere = () => new AuthAPIError("NOT_FOUND", { code: "NOT_FOUND", message: "not found" });

/** Whether the account is on the operator roster right now (the roster is never cached here). */
async function onRoster(userUuid: string): Promise<boolean> {
  try {
    return (await support.isOperator({ userId: toPublicId("user", userUuid) })).operator;
  } catch (e) {
    warn("operator sign-in: roster unavailable; treating the account as not an operator", {
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/**
 * Make the request row and send the email — only for an account on the roster. Returns what was
 * sent (tests read it; the route never returns it). Earlier live rows of the same browser are
 * voided, and an account keeps at most OPERATOR_LIVE_ROWS live rows.
 */
export async function issueOperatorSignIn(input: {
  email: string;
  challenge: string;
  opsOrigin: string;
  locale?: string | null;
  now?: Date;
}): Promise<{ token: string; code: string; requestId: string } | null> {
  if (!(await operatorSignInEnabled())) return null;
  const email = normalizeEmail(input.email);
  const user = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
  if (!user || !(await onRoster(user.id))) return null;
  const now = input.now ?? new Date();
  const id = uuidv7();
  const token = randomBytes(32).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // A new request voids only the live rows of the SAME browser (its challenge): a resend replaces the earlier email,
  // while a stranger's request for the same address, with another challenge, leaves the operator's code and link
  // alone. The live rows of an account are capped (the newest OPERATOR_LIVE_ROWS stay) so requests cannot pile up.
  await db.exec`
    UPDATE operator_sign_in_requests SET used_at = ${now}
    WHERE user_id = ${user.id} AND challenge = ${input.challenge} AND used_at IS NULL`;
  await db.exec`
    INSERT INTO operator_sign_in_requests (id, user_id, link_hash, code_hash, challenge, created_at, expires_at)
    VALUES (${id}, ${user.id}, ${sha256(token)}, ${codeHash(id, code, codeKey())}, ${input.challenge}, ${now},
            ${new Date(now.getTime() + OPERATOR_LINK_TTL_MS)})`;
  await db.exec`
    UPDATE operator_sign_in_requests SET used_at = ${now}
    WHERE user_id = ${user.id} AND used_at IS NULL
      AND id NOT IN (SELECT id FROM operator_sign_in_requests
                     WHERE user_id = ${user.id} AND used_at IS NULL
                     ORDER BY created_at DESC LIMIT ${OPERATOR_LIVE_ROWS})`;
  // Housekeeping: lapsed rows are useless; keep the table small.
  await db.exec`DELETE FROM operator_sign_in_requests WHERE expires_at < now() - interval '1 hour'`;
  await sendAuthEmail({
    kind: "operator_sign_in",
    to: email,
    url: `${input.opsOrigin}/sign-in/link#t=${token}`,
    code,
    expiresInMinutes: OPERATOR_LINK_TTL_MS / MIN,
    locale: input.locale ?? null,
  });
  return { token, code, requestId: id };
}

/** One more wrong try on a row; at the limit the row is void. */
async function countMiss(id: string): Promise<void> {
  await db.exec`
    UPDATE operator_sign_in_requests
    SET attempts = attempts + 1,
        used_at = CASE WHEN attempts + 1 >= ${OPERATOR_CODE_MAX_ATTEMPTS} THEN now() ELSE used_at END
    WHERE id = ${id} AND used_at IS NULL`;
}

/** Consume a live row (link and code both stop working); the account's uuid, or null if it was just used. */
async function consumeRow(id: string): Promise<string | null> {
  const row = await db.queryRow<{ user_id: string }>`
    UPDATE operator_sign_in_requests SET used_at = now()
    WHERE id = ${id} AND used_at IS NULL AND expires_at > now()
    RETURNING user_id`;
  return row?.user_id ?? null;
}

/** The link path: the account (Better Auth user id) to sign in, or why not. */
export async function redeemOperatorLink(
  token: string,
  verifier: string,
): Promise<{ userId: string } | { refusal: OperatorSignInRefusal }> {
  const row = await db.queryRow<Row>`
    SELECT id, user_id, code_hash, challenge, attempts FROM operator_sign_in_requests
    WHERE link_hash = ${sha256(token)} AND used_at IS NULL AND expires_at > now()`;
  if (!row) return { refusal: "invalid" };
  if (!same(sha256(verifier), row.challenge)) {
    // Not the browser that asked. The row stays (the code still works in the asking tab) but
    // the try counts, so a stolen link cannot be hammered.
    await countMiss(row.id);
    return { refusal: "other_browser" };
  }
  const userId = await consumeRow(row.id);
  return userId ? { userId } : { refusal: "invalid" };
}

/** The code path: the newest live row of this address's account made by this browser. */
export async function redeemOperatorCode(
  emailInput: string,
  code: string,
  verifier: string,
): Promise<{ userId: string } | { refusal: OperatorSignInRefusal }> {
  const email = normalizeEmail(emailInput);
  const row = await db.queryRow<Row>`
    SELECT r.id, r.user_id, r.code_hash, r.challenge, r.attempts
    FROM operator_sign_in_requests r JOIN "user" u ON u.id = r.user_id
    WHERE u.email = ${email} AND r.used_at IS NULL AND r.expires_at > now()
      AND r.challenge = ${sha256(verifier)}
    ORDER BY r.created_at DESC LIMIT 1`;
  // The rules (browser binding, tries, constant-time compare, equal work without a row) are pure.
  const verdict = verifyEmailCode({
    row,
    code,
    verifier,
    key: codeKey(),
    now: new Date(),
    maxAttempts: OPERATOR_CODE_MAX_ATTEMPTS,
  });
  if (!verdict.ok) {
    if (verdict.countMissOn) await countMiss(verdict.countMissOn);
    return { refusal: verdict.refusal };
  }
  const userId = await consumeRow(verdict.requestId);
  return userId ? { userId } : { refusal: "invalid" };
}

// --- enrolment rules ----------------------------------------------------------------------------

/**
 * Better Auth routes that reveal or replace an account's second factor (ACA-2432): the TOTP
 * secret, the backup codes, turning two-step off, re-keying it, and adding, renaming (ACA-2438) or
 * removing a passkey.
 * With `allowPasswordless` an account with no password reaches the two-factor ones with a session
 * alone, and the passkey ones never asked for more. For the accounts this covers
 * (`factorBoundCovers`: operators, and accounts with no password) an account that already has a
 * factor needs a session that proved one (`factorBoundDecision`). An account with a password keeps
 * Better Auth's own password check, unchanged (a "Confirm it's you" path for passkeys comes first).
 * `view-backup-codes` is server-only in Better Auth 1.7; it is listed so a release that exposes it
 * is covered.
 */
export const FACTOR_BOUND_PATHS: readonly string[] = [
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
  "/two-factor/view-backup-codes",
  "/two-factor/disable",
  "/two-factor/enable",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
];

/**
 * Pure: may this session use a factor-bound route? Not covered (a member with a password): yes,
 * Better Auth asks for the password. An account with no factor: yes (its first enrolment). An
 * account with one: only a session that proved one.
 */
export function factorBoundDecision(a: {
  covered: boolean;
  hasFactor: boolean;
  sessionFactor: string | null;
}): "allow" | "factor_required" {
  return !a.covered || !a.hasFactor || a.sessionFactor ? "allow" : "factor_required";
}

/**
 * Pure: is a session fresh enough to turn on two-step with no password (ACA-2432)? Better Auth's
 * own rule (`session.freshAge`, seconds; 0 = off), on when the session was made: an old session
 * left open somewhere is not enough to bind a new authenticator to an account.
 */
export function freshEnough(
  createdAt: Date | string,
  freshAgeSeconds: number,
  now: number,
): boolean {
  if (!freshAgeSeconds) return true;
  return now - new Date(createdAt).getTime() < freshAgeSeconds * 1000;
}

async function hasPasswordOf(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ yes: boolean }>`
    SELECT EXISTS (SELECT 1 FROM account WHERE "userId" = ${userUuid}
                   AND "providerId" = 'credential' AND password IS NOT NULL) AS yes`;
  return row?.yes === true;
}

/**
 * Whom the factor-bound guard covers: an account with no password (the hole `allowPasswordless`
 * opens), and every operator, on the roster or invited, password or not. The roster is read
 * fresh; when it can't be read the account is treated as an operator (fail closed).
 */
async function factorBoundCovers(userUuid: string, hasPassword: boolean): Promise<boolean> {
  if (!hasPassword) return true;
  try {
    return (await support.isOperator({ userId: toPublicId("user", userUuid) })).operator;
  } catch {
    return true;
  }
}

/**
 * The two-factor routes `allowPasswordless` opens to an account with no password (verdict SI-3):
 * turning two-step on or off and reading the pending secret. `verify-totp` is not here: it is a
 * sign-in's own second step and the proof of a factor already on.
 *
 * ACA-2764: the backup-code routes are not here either. Every account with a second step has backup
 * codes (a passkey-only member signs in with no password), and identity answers those routes itself
 * (backup-codes-plugin.ts) with a stricter rule than a password: new codes only from a session that
 * proved a real second factor in the last ten minutes; reading them back never. So a passwordless
 * member makes new codes the way an operator does, and still manages no authenticator app.
 */
const BACKUP_CODE_PATHS: readonly string[] = [
  "/two-factor/generate-backup-codes",
  "/two-factor/view-backup-codes",
];
export const PASSWORDLESS_TWO_FACTOR_PATHS: readonly string[] = FACTOR_BOUND_PATHS.filter(
  (p) => p.startsWith("/two-factor/") && !BACKUP_CODE_PATHS.includes(p),
);

/**
 * Pure (SI-3): may an account use the two-factor routes that `allowPasswordless` opens? With a
 * password: yes (Better Auth asks for it). Without one: only on the Ops roster AND with the platform
 * flag `identity.operatorSignIn` read and on.
 */
export function passwordlessFactorDecision(a: {
  hasPassword: boolean;
  onRoster: boolean;
  flagOn: boolean;
}): boolean {
  return a.hasPassword || (a.onRoster && a.flagOn);
}

/** SI-3 for one account, read fresh: the roster unreadable or the flag unknown refuses. */
export async function passwordlessFactorAllowed(userUuid: string): Promise<boolean> {
  if (await hasPasswordOf(userUuid)) return true;
  if (!(await operatorSignInEnabled())) return false;
  return passwordlessFactorDecision({
    hasPassword: false,
    onRoster: await onRoster(userUuid),
    flagOn: true,
  });
}

/**
 * Better Auth routes that start or finish adding a second factor to the signed-in account, judged by
 * the enrolment answer (a proved factor, or an invited operator with no factor yet).
 * `get-totp-uri` is here too (ACA-2432): it returns the secret of an authenticator set-up that was
 * started and never confirmed, which the first code would then turn on. Ops never calls it. For an
 * account whose authenticator is ON it returns that live secret, so an approved recovery never
 * counts for it: recovery counts only where `recoveryCovers` says (ACA-2707 D4).
 */
export const ENROL_START_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/two-factor/get-totp-uri",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

/**
 * Better Auth account routes an operator's session may use only with the enrolment answer
 * (ACA-2438): a session that proved a factor, or an invited operator with no factor yet. Someone
 * who holds only an operator's inbox must not sign the operator out elsewhere, change the address
 * or profile, link or unlink a sign-in, attach a phone number (a phone sign-in outlasts the inbox)
 * or delete the account. Members are not affected; signing out stays open.
 */
export const ACCOUNT_CHANGE_PATHS: readonly string[] = [
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/change-email",
  "/update-user",
  "/link-social",
  "/unlink-account",
  "/delete-user",
  "/phone-number/verify",
];

export type EnrolmentDecision = "allow" | "not_invited";

/**
 * Pure: did this session prove a REAL second factor for an operator (totp, a backup code or a
 * passkey)? An emailed step-up code (`email_code`) is a mailbox proof and never counts: it is not
 * an enrolled factor, so an operator session stamped with it still has none.
 */
export function isOperatorSessionFactor(factor: string | null | undefined): boolean {
  return typeof factor === "string" && OPERATOR_FACTORS.includes(factor);
}

/**
 * Pure: may this signed-in account add a second factor? Not an operator: yes (an ordinary
 * member's own business). An operator whose session already proved a factor: yes. Otherwise only
 * an account with no factor at all whose roster entry is invited and inside its window.
 */
export function enrolmentDecision(a: {
  operator: boolean;
  sessionFactor: string | null;
  hasFactor: boolean;
  enrolUntil: string | null;
  now: number;
  /**
   * ACA-2707: this session is the next sign-in after an approved operator recovery (another
   * operator with `platform_config` approved it after the waiting period; operator-recovery.ts).
   * It may enrol one new factor even though the account had one it could not use. The approval
   * clears the account's factors and the roster window reopens (wave 0), so this also holds when
   * that window could not be reopened: a passkey-only operator who never proved the passkey is
   * never left with no way to enrol (the enrolment deadlock).
   */
  recovery?: boolean;
}): EnrolmentDecision {
  if (!a.operator || isOperatorSessionFactor(a.sessionFactor)) return "allow";
  if (a.recovery === true) return "allow";
  if (a.hasFactor) return "not_invited";
  const until = a.enrolUntil ? Date.parse(a.enrolUntil) : Number.NaN;
  return Number.isFinite(until) && until > a.now ? "allow" : "not_invited";
}

async function factorsOf(userUuid: string): Promise<{ passkeys: number; totp: boolean }> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return { passkeys: row?.passkeys ?? 0, totp: row?.totp === true };
}

/** The decision for a session, read fresh from the roster and the account's factors. */
export async function enrolmentDecisionFor(
  session: {
    userId: string;
    secondFactor?: string | null;
    createdAt?: Date | string;
  },
  /**
   * ACA-2707: an approved recovery may count. Callers pass `recoveryCovers(path)` (a new set-up or
   * a passkey registration, operator-recovery-rule.ts), never `true` for a route that reads back,
   * re-keys or removes a factor or changes the account.
   */
  opts: { recovery?: boolean } = {},
): Promise<EnrolmentDecision> {
  let roster: { operator: boolean; enrolUntil: string | null };
  try {
    roster = await support.isOperator({ userId: toPublicId("user", session.userId) });
  } catch {
    // The roster can't be read: an operator must not slip through as a member (fail closed
    // only costs a retry; a member's enrolment waits a moment too).
    return "not_invited";
  }
  const f = await factorsOf(session.userId);
  const hasFactor = f.passkeys > 0 || f.totp;
  const recovery =
    opts.recovery === true && roster.operator && session.createdAt
      ? (await usableRecoveryFor(session.userId, session.createdAt)) !== null
      : false;
  return enrolmentDecision({
    operator: roster.operator,
    sessionFactor: session.secondFactor ?? null,
    hasFactor,
    enrolUntil: roster.enrolUntil,
    now: Date.now(),
    recovery,
  });
}

/** The signature Better Auth puts on a session token: HMAC-SHA-256 of the token, base64url without padding. */
export function sessionTokenSignature(secret: string, token: string): string {
  return createHmac("sha256", secret).update(token).digest("base64url");
}

/**
 * The session token a `Bearer` request names, accepted the way Better Auth's `bearer` plugin accepts it: a token
 * with a signature (`token.signature`) only when the signature is right, a bare token as it is (the plugin signs it
 * itself unless `requireSignature` is set, which this app does not). The plugin turns the header into a session
 * cookie in its own before-hook, but every before-hook of one request sees the ORIGINAL headers, so a guard of ours
 * that only looked at the cookie would see "no session" for a Bearer caller and let it through (found by
 * console-revamp, 83b6d9b3d). A wrong signature gives null, exactly as the plugin sends such a caller on without a
 * session. For the BEFORE guard only (it only refuses); a hook that writes uses `verifiedSessionRow`.
 */
export function bearerSessionToken(
  header: string | null | undefined,
  secret: string,
): string | null {
  if (!header || header.slice(0, 7).toLowerCase() !== "bearer ") return null;
  const raw = header.slice(7).trim();
  if (!raw) return null;
  if (!raw.includes(".")) return raw;
  let decoded = raw;
  if (raw.includes("%"))
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return null;
    }
  const [token, signature, ...rest] = decoded.split(".");
  if (!token || !signature || rest.length) return null;
  // Compared as BYTES, as the library's verify does: the token a client holds comes from the session cookie, whose
  // signature is standard base64 with padding, while a header may carry it base64url; both decode to the same bytes.
  const expected = createHmac("sha256", secret).update(token).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected) ? token : null;
}

const bearerToken = (c: GenericEndpointContext): string | null =>
  bearerSessionToken(
    c.request?.headers.get("authorization") ?? c.headers?.get("authorization"),
    c.context.secret,
  );

export type SessionRow = {
  id: string;
  userId: string;
  secondFactor: string | null;
  createdAt: Date;
};

/**
 * The session the library itself verified for this request (a cookie, or a Bearer token its plugin turned into
 * one). A session named by a Bearer header that the library did not accept is never this one. A lookup that
 * THROWS reads as "no session" here, which is right only for a hook that writes (it then writes nothing). The
 * REFUSING guards pass `strict` (ACA-777): the library's own `getSessionFromCtx` logs a failed lookup and answers
 * null (so does `findSession` failing once and then working for the route's own lookup), which a guard would take
 * for "no session, nothing to refuse". Strict reads the signed cookie itself, and a lookup that throws refuses
 * (`OPERATOR_SESSION_LOOKUP_FAILED`, 500: try again).
 */
async function verifiedSessionRow(
  c: GenericEndpointContext,
  strict = false,
): Promise<SessionRow | null> {
  if (!strict) {
    const s = await getSessionFromCtx(c).catch(() => null);
    if (!s) return null;
    return db.queryRow<SessionRow>`
      SELECT id, "userId", "secondFactor", "createdAt" FROM session WHERE id = ${s.session.id}`;
  }
  const cookieToken = await c
    .getSignedCookie(c.context.authCookies.sessionToken.name, c.context.secret)
    .catch(() => null);
  if (!cookieToken) return null;
  try {
    const found = await c.context.internalAdapter.findSession(cookieToken);
    if (!found) return null;
    return await db.queryRow<SessionRow>`
      SELECT id, "userId", "secondFactor", "createdAt" FROM session WHERE id = ${found.session.id}`;
  } catch {
    throw lookupFailed();
  }
}

const lookupFailed = () =>
  new AuthAPIError("INTERNAL_SERVER_ERROR", {
    code: "OPERATOR_SESSION_LOOKUP_FAILED",
    message: "the session could not be read; try again",
  });

/**
 * Every session row a REFUSING guard judges (ACA-2438): the verified session (the cookie) AND the live session a
 * Bearer header names correctly, once each. A request can carry both: every before-hook sees the original headers
 * (so the library verifies the cookie), but the bearer plugin then swaps in the Bearer session, and a route that
 * re-reads its session (`sensitiveSessionMiddleware`, e.g. `/two-factor/disable`) acts on that one. Judging only one
 * would let a harmless cookie session vouch for someone else's Bearer session: each guard refuses if any is refused.
 * Empty when the request names no session (Better Auth answers "no session" itself).
 */
export async function sessionRows(c: GenericEndpointContext): Promise<SessionRow[]> {
  const rows: SessionRow[] = [];
  // Strict (ACA-777): a cookie lookup that fails refuses instead of passing as "no session".
  const verified = await verifiedSessionRow(c, true);
  if (verified) rows.push(verified);
  const token = bearerToken(c);
  if (token) {
    const named = await db.queryRow<SessionRow>`
        SELECT id, "userId", "secondFactor", "createdAt" FROM session
        WHERE token = ${token} AND "expiresAt" > now()`.catch(() => {
      throw lookupFailed();
    });
    if (named && !rows.some((r) => r.id === named.id)) rows.push(named);
  }
  return rows;
}

/**
 * Ops is passwordless: these Better Auth routes are refused when the request comes from the Ops
 * origin (the browser's `Origin`, which a page cannot forge). The same account's password, if it
 * has one, still works on the academy console's sign-in host.
 */
export const OPS_REFUSED_PATHS: readonly string[] = [
  "/sign-in/email",
  "/sign-in/username",
  "/sign-in/phone-number",
  "/sign-in/magic-link",
  // The console's typed code (sign-in-code.ts): from the Ops origin it would mint a session outside the operator
  // flow's own protections (the lead's CR3; ACA-1259). Refused whatever the flag says (`OPS_ALWAYS_REFUSED_PATHS`).
  CODE_SIGN_IN_PATH,
  "/sign-in/social",
  "/sign-up/email",
  "/request-password-reset",
  "/forget-password",
  "/reset-password",
];

/**
 * Of `OPS_REFUSED_PATHS`, the routes closed to the Ops origin even while `identity.operatorSignIn` is off: Ops never
 * had the console's typed code, so the kill switch gives nothing back by opening it.
 */
export const OPS_ALWAYS_REFUSED_PATHS: readonly string[] = [CODE_SIGN_IN_PATH];

/** Pure: whether a Better Auth route is closed to a request from `origin`. */
export function refusedOnOps(
  path: string | undefined,
  origin: string | null,
  ops: string,
): boolean {
  return !!path && !!origin && origin === ops && OPS_REFUSED_PATHS.includes(path);
}

// --- the plugin ---------------------------------------------------------------------------------

const tooMany = (retryAfter: number) =>
  new AuthAPIError(
    "TOO_MANY_REQUESTS",
    { code: "RATE_LIMITED", message: RATE_LIMITED },
    { "retry-after": String(Math.max(1, Math.ceil(retryAfter))) },
  );

const refused = (r: OperatorSignInRefusal) =>
  r === "other_browser"
    ? new AuthAPIError("FORBIDDEN", {
        code: "OPERATOR_LINK_OTHER_BROWSER",
        message: "open this link in the browser where you asked for it, or type the code there",
      })
    : r === "void"
      ? new AuthAPIError("FORBIDDEN", {
          code: "OPERATOR_SIGN_IN_VOID",
          message: "too many wrong codes; ask for a new email",
        })
      : new AuthAPIError("FORBIDDEN", {
          code: "OPERATOR_SIGN_IN_INVALID_CODE",
          message: "that link or code didn't work; ask for a new email",
        });

export function operatorSignInPlugin(opts: {
  /** The Ops origin the emailed link opens on (better-auth.ts `opsOrigin`). */
  opsOrigin: () => string;
  counter: IntKeyspace<RateLimitKey>;
  /** Off locally and in tests (each rule is tested through the functions above). */
  limits: boolean;
  /** The caller's address for the per-network limits ("unknown" skips them). */
  clientIp: (headers: Headers | undefined) => string;
}) {
  const take = async (rule: RateLimitRule, value: string) => {
    if (!opts.limits) return;
    // The link and code attempt limits fail CLOSED (ID-D12 follow-up 11): with the cache down a
    // request limit lets requests through, and every new request is five more guesses, so only
    // the attempt limits bound guessing then. A cache outage refuses Ops code sign-in instead
    // (the passkey path is untouched). The request limits stay open, so mail still goes out.
    const d = await consume(opts.counter, rule, value, Date.now(), FAIL_CLOSED_RULES.has(rule));
    if (!d.allowed) throw tooMany(d.retryAfter);
  };
  const signIn = async (
    c: GenericEndpointContext,
    out: { userId: string } | { refusal: OperatorSignInRefusal },
  ): Promise<{ ok: true }> => {
    if ("refusal" in out) throw refused(out.refusal);
    // The roster may have changed in the last ten minutes.
    if (!(await onRoster(out.userId))) throw refused("invalid");
    const user = await c.context.internalAdapter.findUserById(out.userId);
    if (!user) throw refused("invalid");
    const session = await c.context.internalAdapter.createSession(user.id);
    if (!session) throw refused("invalid");
    await setSessionCookie(c, { session, user });
    return { ok: true };
  };
  return {
    id: "operator-sign-in",
    endpoints: {
      requestOperatorSignIn: createAuthEndpoint(
        "/operator-sign-in/request",
        {
          method: "POST",
          body: z.object({
            email: z.string().max(254),
            challenge: z.string().max(64),
            locale: z.string().max(10).optional(),
          }),
        },
        async (c) => {
          if (!(await operatorSignInEnabled())) throw notThere();
          const started = Date.now();
          const email = normalizeEmail(c.body.email);
          if (!EMAIL.test(email) || !CHALLENGE.test(c.body.challenge))
            throw new AuthAPIError("BAD_REQUEST", {
              code: "OPERATOR_SIGN_IN_BAD_REQUEST",
              message: "enter an email address",
            });
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.requestIp, limitNetworkOf(ip));
          // Per address AND network, known or not (a refusal says nothing about the roster, and a stranger's
          // requests do not use up the operator's own allowance); nothing is counted per address across networks.
          await take(OPERATOR_SIGN_IN_LIMITS.cooldown, operatorLimitKey(email, ip));
          await take(OPERATOR_SIGN_IN_LIMITS.requestEmail, operatorLimitKey(email, ip));
          const work = issueOperatorSignIn({
            email,
            challenge: c.body.challenge,
            opsOrigin: opts.opsOrigin(),
            locale: c.body.locale ?? null,
          }).catch((e: unknown) => {
            warn("operator sign-in: request not issued", {
              emailDomain: email.split("@")[1] ?? "",
              // A value-free code only: a mail provider's error text can carry the address (ACA-1042).
              code: failureCode(e),
            });
            return null;
          });
          // The same answer after the same time for every address: the work (a row and an
          // email, for a roster member only) is not waited for past the floor.
          await raceToFloor(work, started);
          return c.json({
            ok: true,
            expiresInSeconds: OPERATOR_LINK_TTL_MS / 1000,
            resendInSeconds: OPERATOR_RESEND_SECONDS,
          });
        },
      ),
      operatorSignInWithLink: createAuthEndpoint(
        "/operator-sign-in/link",
        {
          method: "POST",
          body: z.object({ token: z.string().max(128), verifier: z.string().max(128) }),
        },
        async (c) => {
          if (!(await operatorSignInEnabled())) throw notThere();
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.attemptIp, limitNetworkOf(ip));
          return signIn(c, await redeemOperatorLink(c.body.token, c.body.verifier));
        },
      ),
      operatorSignInWithCode: createAuthEndpoint(
        "/operator-sign-in/code",
        {
          method: "POST",
          body: z.object({
            email: z.string().max(254),
            code: z.string().max(12),
            verifier: z.string().max(128),
          }),
        },
        async (c) => {
          if (!(await operatorSignInEnabled())) throw notThere();
          const started = Date.now();
          const email = normalizeEmail(c.body.email);
          const code = c.body.code.replace(/\s+/g, "");
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.attemptIp, limitNetworkOf(ip));
          // Per address AND network: a stranger's wrong codes do not lock the operator out (the code itself still
          // counts its own wrong tries, OPERATOR_CODE_MAX_ATTEMPTS, wherever they come from).
          await take(OPERATOR_SIGN_IN_LIMITS.attemptEmail, operatorLimitKey(email, ip));
          // An address with a live request does a row update on a wrong code and one without does not, and a right
          // code asks the roster: the answer, a refusal or a sign-in, is held to the floor so none of it shows
          // (ACA-1042, equal-timing.ts).
          return holdToFloor(async () => {
            if (!/^\d{6}$/.test(code)) throw refused("invalid");
            return signIn(c, await redeemOperatorCode(email, code, c.body.verifier));
          }, started);
        },
      ),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            refusedOnOps(ctx.path, ctx.headers?.get("origin") ?? null, opts.opsOrigin()),
          handler: createAuthMiddleware(async (ctx) => {
            // Flag off (or unreadable): Ops keeps its password sign-in and reset exactly as before;
            // the console's typed code stays closed to it either way.
            if (!OPS_ALWAYS_REFUSED_PATHS.includes(ctx.path) && !(await operatorSignInEnabled()))
              return;
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPS_IS_PASSWORDLESS",
              message: "sign in to Ops with a passkey or an email link",
            });
          }),
        },
        {
          matcher: (ctx) => ENROL_START_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // ACA-2707 D4: an approved recovery counts for a NEW set-up and a passkey registration
            // only; `get-totp-uri` (the account's existing secret) always needs the enrolment answer.
            const recovery = recoveryCovers(ctx.path);
            // Every session the request names (none: Better Auth answers "no session" itself).
            for (const s of await sessionRows(ctx)) {
              if ((await enrolmentDecisionFor(s, { recovery })) === "allow") continue;
              throw new AuthAPIError("FORBIDDEN", {
                code: "OPERATOR_ENROLMENT_NOT_INVITED",
                message:
                  "ask an operator with roster access to invite you again before setting up a second factor",
              });
            }
          }),
        },
        {
          // The first code of an authenticator turns it on (and Better Auth then issues a session
          // that counts it): judged like starting one, so a set-up begun inside an invite window
          // cannot be finished after it lapsed. A code for one already on (step-up) is not this.
          matcher: (ctx) => ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            // Every session the request names (none: a sign-in's own verify step, no session yet).
            for (const s of await sessionRows(ctx)) {
              if ((await factorsOf(s.userId)).totp) continue;
              // Two-step is off here: the first code of a set-up, which a recovery may finish (the
              // set-up is the new one from `/two-factor/enable`; a stale one was dropped when the
              // recovery session started, operator-recovery-store.ts `dropStaleTotpSetUp`).
              const recovery = recoveryCovers(ctx.path, { twoStepOn: false });
              if ((await enrolmentDecisionFor(s, { recovery })) === "allow") continue;
              throw new AuthAPIError("FORBIDDEN", {
                code: "OPERATOR_ENROLMENT_NOT_INVITED",
                message:
                  "ask an operator with roster access to invite you again before setting up a second factor",
              });
            }
          }),
        },
        {
          // Operators and accounts with no password: an existing factor is read, reset, turned off
          // or joined by another only by a session that proved one (`FACTOR_BOUND_PATHS`); with no
          // password, turning two-step on needs a fresh session.
          matcher: (ctx) => FACTOR_BOUND_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // Every session the request names (none: Better Auth answers "no session" itself).
            for (const s of await sessionRows(ctx)) {
              const hasPassword = await hasPasswordOf(s.userId);
              const covered = await factorBoundCovers(s.userId, hasPassword);
              if (!covered) continue;
              const f = await factorsOf(s.userId);
              const hasFactor = f.passkeys > 0 || f.totp;
              const decision = factorBoundDecision({
                covered,
                hasFactor,
                sessionFactor: s.secondFactor,
              });
              // ACA-2707 D4: the next sign-in after an approved recovery may start a NEW
              // authenticator set-up or register a passkey (`recoveryCovers`), nothing else: the
              // existing secret (`get-totp-uri`), the backup codes, turning two-step off and
              // removing or renaming a passkey still need a proved factor.
              const recovered =
                decision !== "allow" &&
                recoveryCovers(ctx.path) &&
                (await usableRecoveryFor(s.userId, s.createdAt)) !== null;
              if (decision !== "allow" && !recovered)
                throw new AuthAPIError("FORBIDDEN", {
                  code: "SECOND_FACTOR_REQUIRED",
                  message:
                    "confirm it's you first: sign in again with your authenticator or passkey",
                });
              if (
                ctx.path === "/two-factor/enable" &&
                !hasPassword &&
                !freshEnough(s.createdAt, ctx.context.sessionConfig.freshAge, Date.now())
              )
                throw new AuthAPIError("FORBIDDEN", {
                  code: "SESSION_NOT_FRESH",
                  message: "sign in again to turn on two-step verification",
                });
            }
          }),
        },
        {
          // SI-3: the two-factor routes `allowPasswordless` opens are for an account with no
          // password only when it is on the Ops roster and the platform flag is on. Judged after
          // the factor-bound guard (both only refuse), for every session the request names.
          matcher: (ctx) => PASSWORDLESS_TWO_FACTOR_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            for (const s of await sessionRows(ctx)) {
              if (await passwordlessFactorAllowed(s.userId)) continue;
              throw new AuthAPIError("FORBIDDEN", {
                code: "OPERATOR_PASSWORDLESS_ROSTER_ONLY",
                message:
                  "set a password first: an account without one cannot manage two-step verification",
              });
            }
          }),
        },
        {
          // ACA-2438: an operator changes the account (other sessions, address, profile, sign-ins,
          // phone, deletion) only with the enrolment answer: a session that proved a factor, or an
          // invited operator with no factor yet. The roster is read fresh and an unreadable roster
          // refuses (`enrolmentDecisionFor`). Members are not affected; sign-out stays open.
          // ACA-2707 wave 0: an approved recovery clears the factors and reopens the window, but
          // it opens enrolment only (D4): until a new factor is proved, a session of an account
          // with a usable recovery approval changes nothing on the account.
          matcher: (ctx) => ACCOUNT_CHANGE_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // Every session the request names (none: Better Auth answers "no session" itself).
            for (const s of await sessionRows(ctx)) {
              const recoveryWindow =
                !isOperatorSessionFactor(s.secondFactor) &&
                (await usableRecoveryFor(s.userId, s.createdAt)) !== null;
              if (!recoveryWindow && (await enrolmentDecisionFor(s)) === "allow") continue;
              throw new AuthAPIError("FORBIDDEN", {
                code: "SECOND_FACTOR_REQUIRED",
                message: "confirm it's you first: sign in again with your authenticator or passkey",
              });
            }
          }),
        },
      ],
      // No after-hook writes a session's second factor (ACA-2432): see "Upgrade after enrolment".
    },
  } satisfies BetterAuthPlugin;
}
