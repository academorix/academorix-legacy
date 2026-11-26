import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError as AuthAPIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

import { db } from "./db";
import {
  isMemberFactorGuardedPath,
  memberFactorRequestDecision,
  memberFactorRouteDecision,
  SECOND_FACTOR_REQUIRED,
} from "./member-factor-rule";
import { bearerSessionToken } from "./operator-sign-in";

/*
 * Factor-bound routes for every member (ACA-2437). The rule and the routes are in
 * member-factor-rule.ts: when the account already has a second factor, adding or removing a
 * passkey and turning on, off, reading or re-keying the authenticator need a session that proved
 * one (`session.secondFactor`, set at sign-in by second-factor.ts or in place by
 * POST /identity/me/step-up). An account with no factor yet may still enrol its first one.
 * Confirming an authenticator enrolment from a session (/two-factor/verify-totp, verify-otp) is
 * judged too, so an enrolment planted before the member's first passkey cannot be finished later
 * from a session that proved nothing.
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
 * EVERY session the request names: the one the library verified from the cookie, and the one a
 * `Bearer` header names (with a right signature, or bare), as the bearer plugin would accept it.
 *
 * Both, never one or the other: every before-hook sees the original headers, but after the hooks
 * the bearer plugin REPLACES the session cookie with the header's token, and the passkey
 * registration routes and two-factor enable / disable read the session again from those headers.
 * A guard that judged only the cookie could be shown a cookie of an account with no factor while
 * the endpoint acted on the session in the header (ACA-2437 review). The guard only refuses, so
 * judging every named session is safe; duplicates (the same session twice) are judged once.
 */
export async function requestSessionRows(c: GenericEndpointContext): Promise<SessionRow[]> {
  const rows: SessionRow[] = [];
  const s = await getSessionFromCtx(c).catch(() => null);
  if (s) {
    const row = await db.queryRow<SessionRow>`
      SELECT id, "userId", "secondFactor", "impersonationId" FROM session
      WHERE id = ${s.session.id}`;
    if (row) rows.push(row);
  }
  const token = bearerSessionToken(
    c.request?.headers.get("authorization") ?? c.headers?.get("authorization"),
    c.context.secret,
  );
  if (token) {
    const row = await db.queryRow<SessionRow>`
      SELECT id, "userId", "secondFactor", "impersonationId" FROM session
      WHERE token = ${token} AND "expiresAt" > now()`;
    if (row && !rows.some((r) => r.id === row.id)) rows.push(row);
  }
  return rows;
}

type AccountFactors = { passkeys: number; totpEnabled: boolean };

/** The account's second factors now: how many passkeys, and whether two-step verification is on. */
export async function accountFactors(userUuid: string): Promise<AccountFactors> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return { passkeys: row?.passkeys ?? 0, totpEnabled: row?.totp === true };
}

/** Whether the account has a second factor now: a passkey, or two-step verification turned on. */
export async function accountHasFactor(userUuid: string): Promise<boolean> {
  const f = await accountFactors(userUuid);
  return f.passkeys > 0 || f.totpEnabled;
}

export function memberFactorGuardPlugin() {
  return {
    id: "member-factor-guard",
    hooks: {
      before: [
        {
          matcher: (ctx) => isMemberFactorGuardedPath(ctx.path),
          handler: createAuthMiddleware(async (ctx) => {
            const sessions = await requestSessionRows(ctx);
            if (!sessions.length) return; // Better Auth answers "no session" (or runs a sign-in step) itself
            const decisions = await Promise.all(
              sessions.map(async (s) =>
                memberFactorRouteDecision({
                  path: ctx.path,
                  ...(await accountFactors(s.userId)),
                  sessionFactor: s.secondFactor,
                  impersonated: s.impersonationId !== null,
                }),
              ),
            );
            if (memberFactorRequestDecision(decisions) === "allow") return;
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
