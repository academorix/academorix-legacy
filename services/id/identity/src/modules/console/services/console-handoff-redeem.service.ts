import { createHash, randomBytes } from "node:crypto";

import { toPublicId, uuidv7 } from "@academorix/db";
import type { BetterAuthPlugin } from "better-auth";
import { APIError as AuthAPIError, createAuthEndpoint, getSessionFromCtx } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";

import { db } from "../../../infra/database";
import { membershipOf } from "../../identity/services/membership-store.service";
import { guestRoleRefused, heldGuestRole } from "../../identity/actions/org-sso-sign-in";

/*
 * The console's side of "Open in console" (row 4.39; the flow is described in
 * console-handoff.ts). Kept apart from the mint endpoint so better-auth.ts can load this plugin
 * without importing the authz chain (which imports better-auth.ts back).
 */

export const handoffHash = (token: string) =>
  createHash("sha256").update(token).digest("base64url");

/**
 * The organization whose guest rule the person (Better Auth user id) breaks, or null; throws when
 * it can't be read (org-sso-sign-in.ts `heldGuestRole`). Injectable for the test.
 */
export type GuestRoleOf = (userUuid: string) => Promise<string | null>;

const liveGuestRoleOf: GuestRoleOf = async (userUuid) =>
  (await heldGuestRole(userUuid))?.name ?? null;

/**
 * Burns the token and creates the console session; null when it is unknown, used, expired, or
 * the phone's session or membership has ended. Refused (and no session left) when the person is a
 * guest holding a role a strict organization forbids guests, or that can't be read. Exported for
 * the test.
 */
export async function redeemHandoff(
  token: string,
  guestRoleOf: GuestRoleOf = liveGuestRoleOf,
): Promise<{ sessionToken: string; userId: string } | null> {
  const used = await db.queryRow<{ session_id: string; tenant_id: string }>`
    UPDATE console_handoff_tokens SET used_at = now()
    WHERE token_hash = ${handoffHash(token)} AND used_at IS NULL AND expires_at > now()
    RETURNING session_id, tenant_id`;
  if (!used) return null;
  const sessionToken = randomBytes(24).toString("base64url");
  // The console session is the phone's sign-in continued, not a new one (ACA-2778): it keeps the
  // parent's age and last activity, so an academy's lifetime or idle limit can't be restarted by
  // handing off from another academy (as custom-host-sign-in.ts and the desktop exchange do).
  // ACA-2769: no sign-in hook runs on this insert, so an account closed since the token was minted
  // (deletion asked, erased, merged away; account-deleted-check.ts) gets no session, even when its
  // parent session survived a race with the deletion's delete.
  const row = await db.queryRow<{ userId: string }>`
    INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent",
      "userId", "activeTenantId", "secondFactor", "parentSessionId", "signInMethod", "providerMfa",
      "lastActiveAt")
    SELECT ${uuidv7()}, p."expiresAt", ${sessionToken}, p."createdAt", now(), NULL,
      'academorix-console-handoff', p."userId", ${used.tenant_id}, p."secondFactor", p.id,
      p."signInMethod", p."providerMfa", p."lastActiveAt"
    FROM "session" p JOIN "user" u ON u.id = p."userId"
    WHERE p.id = ${used.session_id} AND p."expiresAt" > now() AND p."impersonationId" IS NULL
      AND u."deletion_requested_at" IS NULL AND u."erased_at" IS NULL AND u.merged_into IS NULL
    RETURNING "userId"`;
  if (!row) return null;
  // Membership may have ended since the token was minted.
  if (!(await membershipOf(toPublicId("user", row.userId), used.tenant_id))) {
    await db.exec`DELETE FROM "session" WHERE token = ${sessionToken}`;
    return null;
  }
  // No sign-in hook runs here either (auth realm r3): a guest holding an owner, admin or forbidden
  // academy-level role of a strict organization gets no console session, nor when it can't be read.
  let organization: string | null;
  try {
    organization = await guestRoleOf(row.userId);
  } catch (e) {
    await db.exec`DELETE FROM "session" WHERE token = ${sessionToken}`;
    throw e;
  }
  if (organization !== null) {
    await db.exec`DELETE FROM "session" WHERE token = ${sessionToken}`;
    throw guestRoleRefused(organization);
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
