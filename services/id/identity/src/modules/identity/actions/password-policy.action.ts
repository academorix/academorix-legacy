import { firstPasswordProblem, normalizeEmail, type PasswordPolicy } from "@academorix/identity";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { api, APIError as EncoreError } from "encore.dev/api";

import { guard } from "#lib/errors";
import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { checkBreached } from "./breach-check.action";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { bearerSessionToken } from "../../operator/services/operator-sign-in.service";
import { ssoRequiredOrganizationOf } from "./org-sso-sign-in";
import { passwordPolicyFor } from "../../security/services/security-settings.service";

/*
 * The password rule's ONE enforcement point (spec 044 Requirement 5): a Better Auth plugin
 * whose `before` hook runs for every route that sets a password — over HTTP (`/auth/*`) and for
 * our own wrappers (`auth.api.signUpEmail`, `resetPassword`, which run the same hook pipeline):
 *
 *   /sign-up/email     body.password      no account yet → the Platform Minimum
 *   /reset-password    body.newPassword   the token's account → its strictest academy rule
 *   /change-password   body.newPassword   the session's account
 *   /set-password      body.newPassword   the session's account (server-only route)
 *
 * The hook runs BEFORE the handler, so a refused password never consumes a reset token. New
 * passwords only: an existing password stays valid until it is next changed (5.6).
 *
 * A member of an organization that requires single sign-on (auth realm r2) can't sign in with a
 * password at all (org-sso-rule.ts), so setting, changing or resetting one is refused with the
 * words apps show: "Your organisation signs you in with SSO" (`ORGANIZATION_SSO_ONLY`).
 */

/** The refusal's code and words (apps show `auth.password.orgSso`, in every language). */
export const ORGANIZATION_SSO_ONLY = "ORGANIZATION_SSO_ONLY";
export const ORGANIZATION_SSO_ONLY_MESSAGE = "Your organisation signs you in with SSO";

export type PasswordRefusalCode =
  | "PASSWORD_TOO_SHORT"
  | "PASSWORD_TOO_LONG"
  | "PASSWORD_TOO_COMMON"
  | "PASSWORD_BREACHED";

export interface PasswordRefusal {
  code: PasswordRefusalCode;
  message: string;
  /** The effective minimum, for "use at least N characters". */
  minLength: number;
}

/** The policy message of Requirement 5.3, verbatim. */
export const BREACHED_MESSAGE = "This password appeared in a data breach — choose another";

/** Why `password` may not be set (or null). Runs the breach check last (it is the slow one). */
export async function passwordRefusal(
  password: string,
  who: { userUuid: string | null; email: string | null },
  policy?: PasswordPolicy,
): Promise<PasswordRefusal | null> {
  const p = policy ?? (await passwordPolicyFor(who.userUuid));
  const problem = firstPasswordProblem(p, password);
  if (problem?.id === "min_length")
    return {
      code: "PASSWORD_TOO_SHORT",
      message: `Use at least ${p.minLength} characters`,
      minLength: p.minLength,
    };
  if (problem?.id === "max_length")
    return {
      code: "PASSWORD_TOO_LONG",
      message: `Use at most ${p.maxLength} characters`,
      minLength: p.minLength,
    };
  if (problem?.id === "not_common")
    return {
      code: "PASSWORD_TOO_COMMON",
      message: "This password is too common — choose another",
      minLength: p.minLength,
    };
  const breach = await checkBreached(password, { recheckFor: who.email });
  if (breach === "breached")
    return { code: "PASSWORD_BREACHED", message: BREACHED_MESSAGE, minLength: p.minLength };
  return null;
}

const FIELD: Record<string, "password" | "newPassword"> = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
  "/set-password": "newPassword",
};

/** The account a reset token belongs to (Better Auth's `reset-password:<token>` row). */
async function resetTokenUser(token: unknown): Promise<string | null> {
  if (typeof token !== "string" || !token || token.length > 512) return null;
  const row = await db.queryRow<{ value: string }>`
    SELECT value FROM verification
    WHERE identifier = ${`reset-password:${token}`} AND "expiresAt" > now()`;
  return row?.value ?? null;
}

async function emailOf(userUuid: string): Promise<string | null> {
  const row = await db.queryRow<{ email: string }>`SELECT email FROM "user" WHERE id = ${userUuid}`;
  return row?.email ?? null;
}

/** The Better Auth plugin (registered in better-auth.ts). */
export function passwordPolicyPlugin(): BetterAuthPlugin {
  return {
    id: "academorix-password-policy",
    hooks: {
      before: [
        {
          matcher: (ctx) => Boolean(ctx.path && FIELD[ctx.path]),
          handler: createAuthMiddleware(async (ctx) => {
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            const password = body[FIELD[ctx.path]!];
            if (typeof password !== "string") return;
            let userUuid: string | null = null;
            let email: string | null = null;
            if (ctx.path === "/sign-up/email") {
              email = typeof body.email === "string" ? normalizeEmail(body.email) : null;
            } else if (ctx.path === "/reset-password") {
              const query = (ctx.query ?? {}) as Record<string, unknown>;
              userUuid = await resetTokenUser(body.token ?? query.token);
              // An unknown / expired token: let Better Auth answer INVALID_TOKEN itself.
              if (!userUuid) return;
            } else {
              const s = await getSessionFromCtx(ctx);
              if (s) {
                userUuid = s.user.id;
                email = s.user.email;
              } else {
                // A Bearer caller (a phone, a script): the bearer plugin turns the header into a session cookie only
                // after every before-hook of the request has run, and each of them sees the ORIGINAL headers, so a
                // cookie-only read finds no session here and would skip the rule for exactly these callers (SI-2).
                const token = bearerSessionToken(
                  ctx.request?.headers.get("authorization") ?? ctx.headers?.get("authorization"),
                  ctx.context.secret,
                );
                const who = token
                  ? await db.queryRow<{ userId: string; email: string }>`
                      SELECT s."userId" AS "userId", u.email AS email
                      FROM session s JOIN "user" u ON u.id = s."userId"
                      WHERE s.token = ${token} AND s."expiresAt" > now()`
                  : null;
                if (!who) return; // Better Auth refuses the unauthenticated call itself.
                userUuid = who.userId;
                email = who.email;
              }
            }
            // A password never signs in a member of an organization that requires single sign-on.
            if (userUuid && (await ssoRequiredOrganizationOf(userUuid)))
              throw new APIError("FORBIDDEN", {
                code: ORGANIZATION_SSO_ONLY,
                message: ORGANIZATION_SSO_ONLY_MESSAGE,
              });
            if (userUuid && !email) email = await emailOf(userUuid);
            const refusal = await passwordRefusal(password, { userUuid, email });
            if (refusal)
              throw new APIError("BAD_REQUEST", { message: refusal.message, code: refusal.code });
          }),
        },
      ],
    },
  };
}

/** Maps a Better Auth error raised by the plugin back to its refusal code (wrappers' mapping). */
export function refusalCodeOf(e: unknown): PasswordRefusalCode | null {
  const x = e as { body?: { code?: string }; code?: string };
  const code = String(x?.body?.code ?? x?.code ?? "");
  return (
    (
      [
        "PASSWORD_BREACHED",
        "PASSWORD_TOO_COMMON",
        "PASSWORD_TOO_SHORT",
        "PASSWORD_TOO_LONG",
      ] as const
    ).find((c) => code === c) ?? null
  );
}

/** The policy message a Better Auth password refusal carries (our plugin's codes only). */
export function passwordMessage(e: unknown): string | null {
  if (!refusalCodeOf(e)) return null;
  const x = e as { body?: { message?: string }; message?: string };
  return String(x?.body?.message ?? x?.message ?? "") || null;
}

interface PasswordPolicyRequest {
  /** A reset link's token: answers that account's rule. Omit for sign-up (the platform rule). */
  token?: string;
}

export interface PasswordPolicyResponse {
  minLength: number;
  maxLength: number;
  breachCheck: boolean;
}

/** `POST /identity/password/policy`: per network (a token answer is a DB read). */
export const PASSWORD_POLICY_LIMIT: RateLimitRule = {
  bucket: "password-policy-ip",
  max: 30,
  windowMs: 60_000,
};

export const passwordPolicy = api(
  // Public on purpose: the sign-up and reset pages show the rule before the visitor has a
  // session. With a token it answers that account's rule (no token / an invalid one = the
  // platform's, the same shape either way). The token is a credential: sensitive.
  { expose: true, auth: false, method: "POST", path: "/identity/password/policy", sensitive: true },
  async (req: PasswordPolicyRequest): Promise<PasswordPolicyResponse> =>
    guard(async () => {
      if (req.token !== undefined && (typeof req.token !== "string" || req.token.length > 512))
        throw EncoreError.invalidArgument("invalid token");
      await hitIp(signupAttempts, PASSWORD_POLICY_LIMIT);
      const userUuid = req.token ? await resetTokenUser(req.token) : null;
      const p = await passwordPolicyFor(userUuid);
      return { minLength: p.minLength, maxLength: p.maxLength, breachCheck: p.breachCheck };
    }),
);
