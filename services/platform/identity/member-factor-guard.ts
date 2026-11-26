import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError as AuthAPIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { db } from "./db";
import {
  isMemberFactorBoundPath,
  memberFactorDecision,
  SECOND_FACTOR_REQUIRED,
} from "./member-factor-rule";
import { bearerSessionToken } from "./operator-sign-in";

/*
 * Factor-bound routes for every member (ACA-2437). The rule and the routes are in
 * member-factor-rule.ts: when the account already has a second factor, adding or removing a
 * passkey and turning on, off, reading or re-keying the authenticator need a session that proved
 * one (`session.secondFactor`, set at sign-in by second-factor.ts or in place by
 * POST /identity/me/step-up). An account with no factor yet may still enrol its first one.
 *
 * The refusal is `403` with body code `SECOND_FACTOR_REQUIRED`. The apps open "Confirm it's you"
 * (a code to POST /identity/me/step-up; a passkey-only member signs in again with the passkey),
 * then retry the action.
 *
 * Registered right after `operatorSignInPlugin` (better-auth.ts), whose enrolment guard judges an
 * operator first. This plugin adds the rule for every member, password or not. It only refuses
 * and writes nothing. A request with no session is left to Better Auth, which answers it.
 */

type SessionRow = {
  id: string;
  userId: string;
  secondFactor: string | null;
  impersonationId: string | null;
};

/**
 * The session this guard judges: the one the library verified for the request (a cookie), else
 * the one a `Bearer` header names (with a right signature, or bare), as the bearer plugin would
 * accept it. Every before-hook of a request sees the original headers, so the bearer plugin has
 * not yet turned the header into a cookie here, and a guard that read only the cookie would let a
 * Bearer caller through. The guard only refuses, so judging the session a header names is safe.
 */
async function sessionRow(c: GenericEndpointContext): Promise<SessionRow | null> {
  const s = await getSessionFromCtx(c).catch(() => null);
  if (s)
    return db.queryRow<SessionRow>`
      SELECT id, "userId", "secondFactor", "impersonationId" FROM session
      WHERE id = ${s.session.id}`;
  const token = bearerSessionToken(
    c.request?.headers.get("authorization") ?? c.headers?.get("authorization"),
    c.context.secret,
  );
  if (!token) return null;
  return db.queryRow<SessionRow>`
    SELECT id, "userId", "secondFactor", "impersonationId" FROM session
    WHERE token = ${token} AND "expiresAt" > now()`;
}

/** Whether the account has a second factor now: a passkey, or two-step verification turned on. */
export async function accountHasFactor(userUuid: string): Promise<boolean> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return (row?.passkeys ?? 0) > 0 || row?.totp === true;
}

export function memberFactorGuardPlugin() {
  return {
    id: "member-factor-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => isMemberFactorBoundPath(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const s = await sessionRow(ctx);
            if (!s) return; // Better Auth answers "no session" itself
            const decision = memberFactorDecision({
              hasFactor: await accountHasFactor(s.userId),
              sessionFactor: s.secondFactor,
              impersonated: s.impersonationId !== null,
            });
            if (decision === "allow") return;
            throw new AuthAPIError("FORBIDDEN", {
              code: SECOND_FACTOR_REQUIRED,
              message:
                "confirm it's you first: use your authenticator, or sign in again with your passkey",
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
