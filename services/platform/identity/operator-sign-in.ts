import { randomUUID } from "node:crypto";

import { toPublicId } from "@academorix/db";
import { normalizeEmail } from "@academorix/identity";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import {
  APIError as AuthAPIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { warn } from "encore.dev/log";
import type { IntKeyspace } from "encore.dev/storage/cache";
import { support } from "~encore/clients";
import * as z from "zod";

import { consume, RATE_LIMITED, type RateLimitKey, type RateLimitRule } from "../../lib/rate-limit";
import { db } from "./db";
import { sendAuthEmail } from "./mailer";
import { CODE_SIGN_IN_PATH, INVALID_CODE, SIGN_IN_CODE_TTL_SECONDS } from "./sign-in-code-rule";

/*
 * Sign-in to Ops: a passkey, or a work-email code; never a password, never a sign-up (console
 * revamp R1-14; owner decision 2026-11-13). The code is the console's typed sign-in code
 * (sign-in-code.ts: Better Auth `emailOTP`, HMAC-stored, six digits, ten minutes, five tries, one
 * refusal answer, never creates an account) with an operator rule on top. Nothing here makes a
 * credential of its own, so nothing new is stored.
 *
 *   POST /auth/operator-sign-in/request  { email, locale? }
 *        Always the same answer, after the same time, whoever the address belongs to. Only an
 *        account on the operator roster gets a code and an email; the email carries the code and
 *        NO link (a link opened in another browser cannot give an `ops.` session through the Ops
 *        Worker's cookie proxy: apps/operator/AGENTS.md rule 7). The code is the console's own
 *        (`createCode`, better-auth.ts), replacing any earlier code of the address.
 *   POST /auth/sign-in/email-otp         { email, otp }            (Better Auth, sign-in-code.ts)
 *        Typed on the Ops origin, through the Ops Worker, so the session cookie is set for the Ops
 *        host. From the Ops origin it works only for an account on the roster, and a refusal is
 *        the console's one answer (`INVALID_OTP`), so an address cannot be probed.
 *
 *   The session has NO second factor (`secondFactorForPath` knows no code route), so it carries
 *   no operator authority until a passkey, an authenticator code or a backup code is proved
 *   (support authority.ts `operatorWith`; the gate's `POST /identity/me/step-up`). An emailed
 *   code is never a factor. This is the forced step: the server refuses every operator action
 *   until a factor exists on the session; the Ops screen only presents it.
 *
 *   Passwords: an account on the roster is refused at `POST /auth/sign-in/email` whatever the
 *   origin (the `OPERATOR_PASSWORD_PATHS` rule), with Better Auth's own wrong-password answer after the
 *   same hashing work, so the answer and its time say nothing about the roster. From the Ops
 *   origin the other ways to start a session (link, social, username, phone, sign-up, password
 *   reset) are closed too (`OPS_REFUSED_PATHS`).
 *
 *   Enrolment (`operatorEnrolmentGuard`): an operator's account may add a passkey or turn on
 *   two-step verification only when (a) this session already proved a second factor, or (b) the
 *   account has no factor at all AND its roster entry is "invited, not yet enrolled" (set by an
 *   operator with `roster` when they invite or reset; seven days). So someone who only controls
 *   the inbox of an established operator cannot enrol a factor of their own.
 *
 *   Factor management (`operatorFactorGuard`): reading, replacing or removing a factor already on
 *   an operator's account (new backup codes, the authenticator's secret, turning two-step off,
 *   deleting or renaming a passkey) needs a session that already proved a factor. Without it, an
 *   inbox-only session could mint backup codes and prove one at `POST /identity/me/step-up`
 *   (check BLOCK, 17 Nov). An unreadable roster refuses (fail closed).
 *
 *   Password reset: an account on the roster never gets a reset link, on any origin. The request
 *   gets Better Auth's own neutral answer, and `/reset-password` refuses a token whose account is
 *   on the roster.
 *
 *   Enrolment upgrade (`operatorEnrolmentUpgrade`): finishing an enrolment proves possession
 *   (a WebAuthn registration with user verification; a TOTP confirmed with a code), so the
 *   session that just did it, and only one the guard above let through, is stamped with the
 *   factor. The operator goes straight to Ops, with no sign-out round trip.
 *
 * Limits (shared cache, hashed keys): requests 1 per 45 s and 5 per 15 min per address, 20 per
 * 15 min per network. The typed code's own limits (five tries, ten per minute per network) are
 * sign-in-code.ts's. Nothing here logs an address (only its domain), a code or a link.
 */

export const OPERATOR_RESEND_SECONDS = 45;
/** Every request answers no sooner than this, whoever the address belongs to. */
const REQUEST_FLOOR_MS = 700;

const MIN = 60_000;
export const OPERATOR_SIGN_IN_LIMITS = {
  cooldown: { bucket: "ops-signin-cooldown", max: 1, windowMs: OPERATOR_RESEND_SECONDS * 1000 },
  requestEmail: { bucket: "ops-signin-request-email", max: 5, windowMs: 15 * MIN },
  requestIp: { bucket: "ops-signin-request-ip", max: 20, windowMs: 15 * MIN },
} as const satisfies Record<string, RateLimitRule>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether the account is on the operator roster right now (never cached here); null = unknown. */
async function rosterMember(userUuid: string): Promise<boolean | null> {
  try {
    return (await support.isOperator({ userId: toPublicId("user", userUuid) })).operator;
  } catch (e) {
    warn("operator sign-in: roster unavailable", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/** Whether the account is on the roster; an unreadable roster counts as "not" (fail closed for Ops). */
const onRoster = async (userUuid: string): Promise<boolean> =>
  (await rosterMember(userUuid)) === true;

async function userIdOf(email: string): Promise<string | null> {
  const row = await db.queryRow<{ id: string }>`SELECT id FROM "user" WHERE email = ${email}`;
  return row?.id ?? null;
}

/**
 * Send the Ops sign-in email, only for an account on the roster. `createCode` stores the code
 * the way the console's does and returns it. Returns what was sent (tests read it; the route
 * never returns it), or null.
 */
export async function issueOperatorCode(input: {
  email: string;
  locale?: string | null;
  createCode: (email: string) => Promise<string>;
}): Promise<{ code: string } | null> {
  const email = normalizeEmail(input.email);
  const id = await userIdOf(email);
  if (!id || !(await onRoster(id))) return null;
  const code = await input.createCode(email);
  await sendAuthEmail({
    kind: "operator_sign_in",
    to: email,
    code,
    expiresInMinutes: SIGN_IN_CODE_TTL_SECONDS / 60,
    dedupe: randomUUID(),
    locale: input.locale ?? null,
  });
  return { code };
}

// --- enrolment rules ----------------------------------------------------------------------------

/** Better Auth routes that start or finish adding a second factor to the signed-in account. */
export const ENROL_START_PATHS: readonly string[] = [
  "/two-factor/enable",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
];

/**
 * Better Auth routes that read, replace or remove a second factor already on the account. An
 * enrolment does not need them (`/two-factor/enable` returns the secret and the backup codes).
 */
export const FACTOR_MANAGE_PATHS: readonly string[] = [
  "/two-factor/generate-backup-codes",
  "/two-factor/get-totp-uri",
  "/two-factor/disable",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
];

/** Password-reset routes: never for an account on the roster, on any origin. */
export const OPERATOR_RESET_REQUEST_PATHS: readonly string[] = [
  "/request-password-reset",
  "/forget-password",
];
export const OPERATOR_RESET_PATH = "/reset-password";

/** Better Auth's own answer to a reset request, the same whether the address exists or not. */
const RESET_NEUTRAL = {
  status: true,
  message: "If this email exists in our system, check your email for the reset link",
} as const;

export type EnrolmentDecision = "allow" | "not_invited";

/**
 * Pure: may this session read, replace or remove a factor on its account? A member: yes. An
 * operator (or an account whose roster could not be read, `operator: null`): only when this
 * session already proved a factor.
 */
export function factorManageDecision(a: {
  operator: boolean | null;
  sessionFactor: string | null;
}): "allow" | "needs_factor" {
  if (a.operator === false || a.sessionFactor) return "allow";
  return "needs_factor";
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

/**
 * The session token of a `Bearer` request. Better Auth's `bearer` plugin turns the header into a
 * session cookie in its own before-hook, but every before-hook of one request sees the ORIGINAL
 * headers (the converted ones apply only after all of them ran), so a guard of ours that only
 * looked at the cookie would see "no session" for a Bearer caller and let it through. We read the
 * token ourselves. The signature is not checked here: a guard only ever refuses, and the endpoint
 * itself still demands a valid signed session.
 */
function bearerToken(c: GenericEndpointContext): string | null {
  const header = c.request?.headers.get("authorization") ?? c.headers?.get("authorization");
  if (!header || header.slice(0, 7).toLowerCase() !== "bearer ") return null;
  const raw = header.slice(7).trim();
  if (!raw) return null;
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep the raw value
  }
  return decoded.split(".")[0] || null;
}

/** The session row behind a Better Auth request context, with our own columns. */
async function sessionRow(
  c: GenericEndpointContext,
): Promise<{ id: string; userId: string; secondFactor: string | null } | null> {
  const s = await getSessionFromCtx(c).catch(() => null);
  if (s)
    return db.queryRow<{ id: string; userId: string; secondFactor: string | null }>`
      SELECT id, "userId", "secondFactor" FROM session WHERE id = ${s.session.id}`;
  const token = bearerToken(c);
  if (!token) return null;
  return db.queryRow<{ id: string; userId: string; secondFactor: string | null }>`
    SELECT id, "userId", "secondFactor" FROM session
    WHERE token = ${token} AND "expiresAt" > now()`;
}

/**
 * Ops is passwordless: these Better Auth routes are refused when the request comes from the Ops
 * origin (the browser's `Origin`, which a page cannot forge). A roster account's password is
 * refused on every origin by `OPERATOR_PASSWORD_PATHS`; this list also closes the routes that
 * would start a session or a sign-up from Ops for anyone.
 */
export const OPS_REFUSED_PATHS: readonly string[] = [
  "/sign-in/email",
  "/sign-in/username",
  "/sign-in/phone-number",
  "/sign-in/magic-link",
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

// --- the password rule --------------------------------------------------------------------------

/** Better Auth's own answer to a wrong email or password (what an operator's password gets). */
const WRONG_PASSWORD = {
  code: "INVALID_EMAIL_OR_PASSWORD",
  message: "Invalid email or password",
} as const;

/** Password routes: an account on the roster never signs in with one. */
export const OPERATOR_PASSWORD_PATHS: readonly string[] = ["/sign-in/email"];

// --- the plugin ---------------------------------------------------------------------------------

const tooMany = (retryAfter: number) =>
  new AuthAPIError(
    "TOO_MANY_REQUESTS",
    { code: "RATE_LIMITED", message: RATE_LIMITED },
    { "retry-after": String(Math.max(1, Math.ceil(retryAfter))) },
  );

const emailOf = (body: unknown): string | null => {
  const e = (body as { email?: unknown } | null | undefined)?.email;
  return typeof e === "string" && e.length <= 254 ? normalizeEmail(e) : null;
};

export function operatorSignInPlugin(opts: {
  /** The Ops origin (better-auth.ts `opsOrigin`): where the code is typed. */
  opsOrigin: () => string;
  /** Stores a sign-in code for the address as the console does and returns it. */
  createCode: (email: string) => Promise<string>;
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
  return {
    id: "operator-sign-in",
    endpoints: {
      requestOperatorSignIn: createAuthEndpoint(
        "/operator-sign-in/request",
        {
          method: "POST",
          body: z.object({
            email: z.string().max(254),
            locale: z.string().max(10).optional(),
          }),
        },
        async (c) => {
          const started = Date.now();
          const email = normalizeEmail(c.body.email);
          if (!EMAIL.test(email))
            throw new AuthAPIError("BAD_REQUEST", {
              code: "OPERATOR_SIGN_IN_BAD_REQUEST",
              message: "enter your work email address",
            });
          const ip = opts.clientIp(c.headers);
          if (ip !== "unknown") await take(OPERATOR_SIGN_IN_LIMITS.requestIp, ip);
          // Per address, known or not: a refusal says nothing about the roster.
          await take(OPERATOR_SIGN_IN_LIMITS.cooldown, email);
          await take(OPERATOR_SIGN_IN_LIMITS.requestEmail, email);
          const work = issueOperatorCode({
            email,
            locale: c.body.locale ?? null,
            createCode: opts.createCode,
          }).catch((e: unknown) => {
            warn("operator sign-in: code not issued", {
              emailDomain: email.split("@")[1] ?? "",
              error: e instanceof Error ? e.name : "unknown",
            });
            return null;
          });
          // The same answer after the same time for every address: the work (a code and an
          // email, for a roster member only) is not waited for past the floor.
          await Promise.race([work, new Promise((r) => setTimeout(r, REQUEST_FLOOR_MS))]);
          const left = REQUEST_FLOOR_MS - (Date.now() - started);
          if (left > 0) await new Promise((r) => setTimeout(r, left));
          return c.json({
            ok: true,
            expiresInSeconds: SIGN_IN_CODE_TTL_SECONDS,
            resendInSeconds: OPERATOR_RESEND_SECONDS,
          });
        },
      ),
    },
    hooks: {
      before: [
        {
          // From the Ops origin the other ways in are closed.
          matcher: (ctx) =>
            refusedOnOps(ctx.path, ctx.headers?.get("origin") ?? null, opts.opsOrigin()),
          handler: createAuthMiddleware(async () => {
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPS_IS_PASSWORDLESS",
              message: "sign in to Ops with a passkey or a code sent to your work email",
            });
          }),
        },
        {
          // A password never signs an operator in, on any origin. Same answer and same work as a
          // wrong password, so neither the answer nor its time says who is an operator.
          matcher: (ctx) => OPERATOR_PASSWORD_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx.body);
            if (!email) return;
            const id = await userIdOf(email);
            // Unreadable roster: fail open here (password sign-in of every member would stop), the
            // session of a password sign-in still needs a proved second factor to act as an operator.
            if (!id || (await rosterMember(id)) !== true) return;
            const password = (ctx.body as { password?: unknown }).password;
            await ctx.context.password.hash(typeof password === "string" ? password : "");
            throw AuthAPIError.from("UNAUTHORIZED", WRONG_PASSWORD);
          }),
        },
        {
          // The code typed on the Ops origin works for the roster only; everyone else gets the
          // console's one refusal.
          matcher: (ctx) =>
            ctx.path === CODE_SIGN_IN_PATH &&
            (ctx.headers?.get("origin") ?? null) === opts.opsOrigin(),
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx.body);
            const id = email ? await userIdOf(email) : null;
            if (id && (await onRoster(id))) return;
            throw AuthAPIError.from("BAD_REQUEST", INVALID_CODE);
          }),
        },
        {
          // A factor already on an operator's account is read, replaced or removed only from a
          // session that proved one (an emailed code is never a factor).
          matcher: (ctx) => FACTOR_MANAGE_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const s = await sessionRow(ctx);
            if (!s) return; // Better Auth answers "no session" itself
            const operator = s.secondFactor ? true : await rosterMember(s.userId);
            if (factorManageDecision({ operator, sessionFactor: s.secondFactor }) === "allow")
              return;
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPERATOR_FACTOR_REQUIRED",
              message: "confirm with your passkey or authenticator before changing a second factor",
            });
          }),
        },
        {
          // No reset link for an account on the roster, on any origin: Better Auth's own neutral
          // answer, after the same dummy lookup it does for an unknown address.
          matcher: (ctx) => OPERATOR_RESET_REQUEST_PATHS.includes(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const email = emailOf(ctx.body);
            const id = email ? await userIdOf(email) : null;
            // Unreadable roster: refuse the link too (fail closed; a member retries).
            if (!id || (await rosterMember(id)) === false) return;
            await ctx.context.internalAdapter.findVerificationValue("dummy-verification-token");
            return ctx.json(RESET_NEUTRAL);
          }),
        },
        {
          // A reset token whose account is on the roster (issued before this rule) is refused.
          matcher: (ctx) => ctx.path === OPERATOR_RESET_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const token = (ctx.body as { token?: unknown } | null | undefined)?.token;
            if (typeof token !== "string" || token.length > 200) return;
            const row = await db.queryRow<{ value: string }>`
              SELECT value FROM verification WHERE identifier = ${`reset-password:${token}`}`;
            if (!row || (await rosterMember(row.value)) === false) return;
            throw new AuthAPIError("FORBIDDEN", {
              code: "OPS_IS_PASSWORDLESS",
              message: "sign in to Ops with a passkey or a code sent to your work email",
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
      ],
      after: [
        {
          // A finished enrolment proves possession: stamp the session that just did it. The
          // `before` guard above already refused anyone who may not enrol.
          matcher: (ctx) =>
            ctx.path === "/passkey/verify-registration" || ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned as { statusCode?: unknown } | undefined;
            if (returned instanceof Error || typeof returned?.statusCode === "number") return;
            const s = await sessionRow(ctx);
            // A sign-in's own verify step has no session yet (it creates one, stamped by the
            // session hook); a session that already has a factor needs nothing.
            if (!s || s.secondFactor) return;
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
