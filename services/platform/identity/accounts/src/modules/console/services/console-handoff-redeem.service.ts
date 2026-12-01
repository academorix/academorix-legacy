import { createHash, randomBytes } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import type { BetterAuthPlugin } from "better-auth";
import { APIError as AuthAPIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";

import { db } from "../../../infra/database";
import { membershipOf } from "../../identity/services/membership-store.service";

/*
 * The console's side of "Open in console" (row 4.39; the flow is described in
 * console-handoff.ts). Kept apart from the mint endpoint so better-auth.ts can load this plugin
 * without importing the authz chain (which imports better-auth.ts back).
 */

export const handoffHash = (token: string) =>
  createHash("sha256").update(token).digest("base64url");

/**
 * Burns the token and creates the console session; null when it is unknown, used, expired, or
 * the phone's session or membership has ended. Exported for the test.
 */
export async function redeemHandoff(
  token: string,
): Promise<{ sessionToken: string; userId: string } | null> {
  const used = await db.queryRow<{ session_id: string; tenant_id: string }>`
    UPDATE console_handoff_tokens SET used_at = now()
    WHERE token_hash = ${handoffHash(token)} AND used_at IS NULL AND expires_at > now()
    RETURNING session_id, tenant_id`;
  if (!used) return null;
  const sessionToken = randomBytes(24).toString("base64url");
  const row = await db.queryRow<{ userId: string }>`
    INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent",
      "userId", "activeTenantId", "secondFactor", "parentSessionId")
    SELECT ${uuidv7()}, p."expiresAt", ${sessionToken}, now(), now(), NULL, 'academorix-console-handoff',
      p."userId", ${used.tenant_id}, p."secondFactor", p.id
    FROM "session" p
    WHERE p.id = ${used.session_id} AND p."expiresAt" > now() AND p."impersonationId" IS NULL
    RETURNING "userId"`;
  if (!row) return null;
  // Membership may have ended since the token was minted.
  if (!(await membershipOf(toPublicId("user", row.userId), used.tenant_id))) {
    await db.exec`DELETE FROM "session" WHERE token = ${sessionToken}`;
    return null;
  }
  return { sessionToken, userId: row.userId };
}

/** `POST /auth/console-handoff/redeem` — public: the browser has no session for us yet. */
export function consoleHandoffPlugin() {
  return {
    id: "console-handoff",
    endpoints: {
      redeemConsoleHandoff: createAuthEndpoint(
        "/console-handoff/redeem",
        { method: "POST", body: z.object({ token: z.string().max(256) }) },
        async (c) => {
          // A browser already signed in as someone else keeps that session: a link someone
          // sent must not swap whose console this is.
          const current = await getSessionFromCtx(c).catch(() => null);
          const out = await redeemHandoff(c.body.token);
          if (!out)
            throw new AuthAPIError("FORBIDDEN", {
              code: "HANDOFF_EXPIRED",
              message: "link expired",
            });
          if (current && current.user.id !== out.userId) {
            await db.exec`DELETE FROM "session" WHERE token = ${out.sessionToken}`;
            throw new AuthAPIError("CONFLICT", {
              code: "SIGNED_IN_AS_OTHER",
              message: "signed in as someone else",
            });
          }
          const session = await c.context.internalAdapter.findSession(out.sessionToken);
          if (!session)
            throw new AuthAPIError("FORBIDDEN", {
              code: "HANDOFF_EXPIRED",
              message: "link expired",
            });
          await setSessionCookie(c, session);
          return c.json({ ok: true });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
