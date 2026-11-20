import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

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
import { settings, support } from "~encore/clients";
import * as z from "zod";

import { consume, RATE_LIMITED, type RateLimitKey, type RateLimitRule } from "../../lib/rate-limit";
import { STEP_UP_MAX_AGE_MS } from "../../lib/step-up";
import { db } from "./db";
import { sendAuthEmail } from "./mailer";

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
 *   proved (lib/support-access.ts). An email link is never a factor.
 *
 *   Enrolment (`operatorEnrolmentGuard`): an operator's account may add a passkey or turn on
 *   two-step verification only when (a) this session already proved a second factor, or (b) the
 *   account has no factor at all AND its roster entry is "invited, not yet enrolled" (set by an
 *   operator with `roster` when they invite or reset; seven days). So someone who only controls
 *   the inbox of an established operator cannot enrol a factor of their own.
 *
 *   Enrolment upgrade (`operatorEnrolmentUpgrade`): finishing an enrolment proves possession
 *   (a WebAuthn registration with user verification; a TOTP confirmed with a code), so the
 *   session that just did it — and only one the guard above let through — is stamped with the
 *   factor. The operator goes straight to Ops, with no sign-out round trip.
 *
 * Limits (shared cache, hashed keys): requests 1 per 45 s and 5 per 15 min per address, 20 per
 * 15 min per network; link and code attempts 10 per 15 min per address and 30 per network.
 * Nothing here logs an address (only its domain), a token, a code or a link.
 */

export const OPERATOR_LINK_TTL_MS = 10 * 60_000;
export const OPERATOR_RESEND_SECONDS = 45;
export const OPERATOR_CODE_MAX_ATTEMPTS = 5;
/** Every request answers no sooner than this, whoever the address belongs to. */
const REQUEST_FLOOR_MS = 700;

const MIN = 60_000;
export const OPERATOR_SIGN_IN_LIMITS = {
  cooldown: { bucket: "ops-signin-cooldown", max: 1, windowMs: OPERATOR_RESEND_SECONDS * 1000 },
  requestEmail: { bucket: "ops-signin-request-email", max: 5, windowMs: 15 * MIN },
  requestIp: { bucket: "ops-signin-request-ip", max: 20, windowMs: 15 * MIN },
  attemptEmail: { bucket: "ops-signin-attempt-email", max: 10, windowMs: 15 * MIN },
  attemptIp: { bucket: "ops-signin-attempt-ip", max: 30, windowMs: 15 * MIN },
} as const satisfies Record<string, RateLimitRule>;

const sha256 = (v: string) => createHash("sha256").update(v).digest("base64url");
/** The code's hash, salted with its request (a code means nothing outside its row). */
const codeHash = (requestId: string, code: string) => sha256(`${requestId}:${code}`);
const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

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
 * sent (tests read it; the route never returns it). Earlier live rows of the account are voided.
 */
export async function issueOperatorSignIn(input: {
  email: string;
  challenge: string;
  opsOrigin: string;
  locale?: string | null;
  now?: Date;
}): Promise<{ token: string; code: string; requestId: string } | null> {
  const email = normalizeEmail(input.email);
  const user = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
  if (!user || !(await onRoster(user.id))) return null;
  const now = input.now ?? new Date();
  const id = uuidv7();
  const token = randomBytes(32).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.exec`
    UPDATE operator_sign_in_requests SET used_at = ${now}
    WHERE user_id = ${user.id} AND used_at IS NULL`;
  await db.exec`
    INSERT INTO operator_sign_in_requests (id, user_id, link_hash, code_hash, challenge, created_at, expires_at)
    VALUES (${id}, ${user.id}, ${sha256(token)}, ${codeHash(id, code)}, ${input.challenge}, ${now},
            ${new Date(now.getTime() + OPERATOR_LINK_TTL_MS)})`;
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
  // The same work with or without a row, so the answer's timing says nothing about the address.
  const expected = row ? row.code_hash : codeHash("none", "000000");
  const ok = same(codeHash(row?.id ?? "none", code), expected) && !!row;
  if (!row) return { refusal: "invalid" };
  if (!ok) {
    await countMiss(row.id);
    return {
      refusal: row.attempts + 1 >= OPERATOR_CODE_MAX_ATTEMPTS ? "void" : "invalid",
    };
  }
  const userId = await consumeRow(row.id);
  return userId ? { userId } : { refusal: "invalid" };
}

// --- enrolment rules ----------------------------------------------------------------------------

/** Better Auth routes that start or finish adding a second factor to the signed-in account. */
export const ENROL_START_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

export type EnrolmentDecision = "allow" | "not_invited";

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
}): EnrolmentDecision {
  if (!a.operator || a.sessionFactor) return "allow";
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

/**
 * The Better Auth routes `allowPasswordless` opens to an account with no password (N8): the
 * library asks a password of everyone who has one, and of nobody else.
 */
export const PASSWORDLESS_FACTOR_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
];

/** The platform setting that lets roster members with no password manage their authenticator. */
export const PASSWORDLESS_OPERATORS_KEY = "security.factor.passwordlessOperators";

/** The routes that change or read an existing second factor (everything but a first enable). */
const FACTOR_CHANGING_PATHS: readonly string[] = [
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/generate-backup-codes",
];

/**
 * A fresh proof at least as strong as the factor itself: a passkey, or the current authenticator
 * code, within the step-up window (lib/step-up.ts). A backup code or an emailed link is not one.
 */
export function freshStrongProof(
  s: { secondFactor: string | null; secondFactorAt: Date | string | null },
  nowMs: number,
): boolean {
  if (s.secondFactor !== "passkey" && s.secondFactor !== "totp") return false;
  if (!s.secondFactorAt) return false;
  const at = new Date(s.secondFactorAt).getTime();
  return Number.isFinite(at) && nowMs - at >= 0 && nowMs - at <= STEP_UP_MAX_AGE_MS;
}

/**
 * Pure: may this account use a PASSWORDLESS_FACTOR_PATHS route? One with a password: yes (the
 * library asks for it). One with none (lead verdict N8, wave 9): only a roster member while the
 * platform setting is on, AND, to change an existing factor (turn two-step off, read the
 * authenticator secret, make backup codes, or enable when a factor already exists), only on a
 * session with a fresh passkey or authenticator-code proof. A session backed only by an emailed
 * link never changes a second factor. A first enrolment (no factor yet) needs no proof: there is
 * nothing to prove with; the roster's enrolment window guards it (enrolmentDecisionFor).
 */
export function passwordlessFactorDecision(a: {
  hasPassword: boolean;
  operator: boolean;
  allowed: boolean;
  path?: string;
  hasFactor?: boolean;
  freshProof?: boolean;
}): "allow" | "refuse" | "step_up" {
  if (a.hasPassword) return "allow";
  if (!a.operator || !a.allowed) return "refuse";
  const changes =
    FACTOR_CHANGING_PATHS.includes(a.path ?? "") ||
    (a.path === "/two-factor/enable" && a.hasFactor === true);
  if (changes && !a.freshProof) return "step_up";
  return "allow";
}

async function hasPassword(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM account
    WHERE "userId" = ${userUuid} AND "providerId" = 'credential' AND password IS NOT NULL`;
  return (row?.n ?? 0) > 0;
}

/** The setting, read fresh; a Settings Service that can't answer reads as off (fail closed). */
async function passwordlessOperatorsAllowed(): Promise<boolean> {
  try {
    const r = await settings.platformValues({ keys: [PASSWORDLESS_OPERATORS_KEY] });
    return r.values[PASSWORDLESS_OPERATORS_KEY] !== false;
  } catch {
    return false;
  }
}

/** The decision for a session, read fresh from the roster and the account's factors. */
export async function enrolmentDecisionFor(session: {
  userId: string;
  secondFactor?: string | null;
}): Promise<EnrolmentDecision> {
  let roster: { operator: boolean; enrolUntil: string | null };
  try {
    roster = await support.isOperator({ userId: toPublicId("user", session.userId) });
  } catch {
    // The roster can't be read: an operator must not slip through as a member (fail closed
    // only costs a retry; a member's enrolment waits a moment too).
    return "not_invited";
  }
  const f = await factorsOf(session.userId);
  return enrolmentDecision({
    operator: roster.operator,
    sessionFactor: session.secondFactor ?? null,
    hasFactor: f.passkeys > 0 || f.totp,
    enrolUntil: roster.enrolUntil,
    now: Date.now(),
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

type SessionRow = {
  id: string;
  userId: string;
  secondFactor: string | null;
  secondFactorAt: Date | string | null;
};

/**
 * The session the library itself verified for this request (a cookie, or a Bearer token its plugin turned into
 * one): the only session a hook that WRITES may act on (the second-factor stamp). A session named by a Bearer
 * header that the library did not accept is never this one.
 */
async function verifiedSessionRow(c: GenericEndpointContext): Promise<SessionRow | null> {
  const s = await getSessionFromCtx(c).catch(() => null);
  if (!s) return null;
  return db.queryRow<SessionRow>`
    SELECT id, "userId", "secondFactor", "secondFactorAt" FROM session WHERE id = ${s.session.id}`;
}

/** The session row a REFUSING guard judges: the verified session, else the one a Bearer header names correctly. */
async function sessionRow(c: GenericEndpointContext): Promise<SessionRow | null> {
  const verified = await verifiedSessionRow(c);
  if (verified) return verified;
  const token = bearerToken(c);
  if (!token) return null;
  return db.queryRow<SessionRow>`
    SELECT id, "userId", "secondFactor", "secondFactorAt" FROM session
    WHERE token = ${token} AND "expiresAt" > now()`;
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
  // The academy console's typed code (sign-in-code.ts) is not an Ops way in: Ops has its own code
  // route (/operator-sign-in/code, bound to the asking browser). Refused here whatever the
  // identity.operatorSignIn flag says (lead ruling K4, replacing CR3).
  "/sign-in/email-otp",
  "/sign-in/social",
  "/sign-up/email",
  "/request-password-reset",
  "/forget-password",
  "/reset-password",
];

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
    const d = await consume(opts.counter, rule, value);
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
          const started = Date.now();
          const email = normalizeEmail(c.body.email);
          if (!EMAIL.test(email) || !CHALLENGE.test(c.body.challenge))
            throw new AuthAPIError("BAD_REQUEST", {
              code: "OPERATOR_SIGN_IN_BAD_REQUEST",
              message: "enter an email address",
            });
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.requestIp, ip);
          // Per address, known or not: a refusal says nothing about the roster.
          await take(OPERATOR_SIGN_IN_LIMITS.cooldown, email);
          await take(OPERATOR_SIGN_IN_LIMITS.requestEmail, email);
          const work = issueOperatorSignIn({
            email,
            challenge: c.body.challenge,
            opsOrigin: opts.opsOrigin(),
            locale: c.body.locale ?? null,
          }).catch((e: unknown) => {
            warn("operator sign-in: request not issued", {
              emailDomain: email.split("@")[1] ?? "",
              error: e instanceof Error ? e.message : String(e),
            });
            return null;
          });
          // The same answer after the same time for every address: the work (a row and an
          // email, for a roster member only) is not waited for past the floor.
          await Promise.race([work, new Promise((r) => setTimeout(r, REQUEST_FLOOR_MS))]);
          const left = REQUEST_FLOOR_MS - (Date.now() - started);
          if (left > 0) await new Promise((r) => setTimeout(r, left));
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
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.attemptIp, ip);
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
          const email = normalizeEmail(c.body.email);
          const code = c.body.code.replace(/\s+/g, "");
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.attemptIp, ip);
          await take(OPERATOR_SIGN_IN_LIMITS.attemptEmail, email);
          if (!/^\d{6}$/.test(code)) throw refused("invalid");
          return signIn(c, await redeemOperatorCode(email, code, c.body.verifier));
        },
      ),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            refusedOnOps(ctx.path, ctx.headers?.get("origin") ?? null, opts.opsOrigin()),
          handler: createAuthMiddleware(async () => {
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPS_IS_PASSWORDLESS",
              message: "sign in to Ops with a passkey or an email link",
            });
          }),
        },
        {
          matcher: (ctx) => ENROL_START_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const s = await sessionRow(ctx);
            if (!s) return; // Better Auth answers "no session" itself
            if ((await enrolmentDecisionFor(s)) === "allow") return;
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPERATOR_ENROLMENT_NOT_INVITED",
              message:
                "ask an operator with roster access to invite you again before setting up a second factor",
            });
          }),
        },
        {
          // N8 (lead, wave 9): `allowPasswordless` is kept for the roster only. An account with no
          // password anywhere else (a magic-link or social member) is refused. A roster member with
          // no password changes an existing factor (turns two-step off, reads the authenticator
          // secret, makes backup codes, enables over an existing factor) only on a session with a
          // fresh passkey or authenticator-code proof: never on an emailed-link session alone.
          matcher: (ctx) => PASSWORDLESS_FACTOR_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const s = await sessionRow(ctx);
            if (!s) return; // Better Auth answers "no session" itself
            if (await hasPassword(s.userId)) return;
            const f = await factorsOf(s.userId);
            const decision = passwordlessFactorDecision({
              hasPassword: false,
              operator: await onRoster(s.userId),
              allowed: await passwordlessOperatorsAllowed(),
              path: ctx.path ?? "",
              hasFactor: f.passkeys > 0 || f.totp,
              freshProof: freshStrongProof(s, Date.now()),
            });
            if (decision === "allow") return;
            if (decision === "step_up")
              throw new AuthAPIError("FORBIDDEN", {
                code: "FACTOR_CHANGE_NEEDS_PROOF",
                message:
                  "confirm with your passkey or your authenticator code first, then change two-step verification",
              });
            throw new AuthAPIError("FORBIDDEN", {
              code: "PASSWORD_REQUIRED_FOR_FACTOR",
              message: "set a password on your account before changing two-step verification",
            });
          }),
        },
      ],
      after: [
        {
          // A finished enrolment proves possession: stamp the session that just did it. The
          // `before` guard above already refused anyone who may not enrol.
          matcher: (ctx) =>
            ctx.path === "/passkey/verify-registration" || ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as
              | { statusCode?: unknown; user?: { id?: string }; userId?: string }
              | undefined;
            if (returned instanceof Error || typeof returned?.statusCode === "number") return;
            // Only a session the library verified: this hook WRITES, so a Bearer header the library did not
            // accept (a wrong signature) must never lead it to some other session.
            const s = await verifiedSessionRow(ctx);
            // A sign-in's own verify step has no session yet (it creates one, stamped by the
            // session hook); a session that already has a factor needs nothing.
            if (!s || s.secondFactor) return;
            // The code or passkey that was just proven must be the SESSION'S OWN person's. A request can carry
            // somebody's session (a link session, a Bearer header) and finish its own two-factor sign-in with its own
            // correct code: the answer then names that other person, not the session's, and nothing is stamped.
            const provenFor =
              ctx.path === "/passkey/verify-registration" ? returned?.userId : returned?.user?.id;
            if (provenFor !== s.userId) return;
            if (!(await onRoster(s.userId))) return;
            const factor = ctx.path === "/passkey/verify-registration" ? "passkey" : "totp";
            const f = await factorsOf(s.userId);
            // Only when the factor really is on the account now.
            if (factor === "passkey" ? f.passkeys === 0 : !f.totp) return;
            await db.exec`
              UPDATE session SET "secondFactor" = ${factor}, "secondFactorAt" = now()
              WHERE id = ${s.id} AND "impersonationId" IS NULL`;
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
