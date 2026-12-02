import { fromPublicId, toPublicId } from "@academorix/db";
import { generateRandomString, makeSignature } from "better-auth/crypto";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { NO_ROTATION_COOKIE } from "../../../../../../platform/service-kit/session-credential";
import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../platform/iam/src/modules/grants/events/events.event";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { rotationCarrier, sessionCookieHeader, type RotationReason } from "./session-rotation-rule";
import { sessionIdOf } from "./session-ref";

/*
 * Session token rotation (ACA-2769; the rules and the why: session-rotation-rule.ts).
 *
 *   rotateCallerSession(a, reason)          the step-up endpoints and switch-tenant call it after
 *                                            their write; the answer carries the new token (a
 *                                            cookie, or `sessionToken` for a bearer app)
 *   POST /identity/me/session/rotate        a session a role change marked swaps its token (the
 *                                            only endpoint such a session may call)
 *   grant-changed subscription              a role given or taken marks the member's sessions
 *
 * The new token is 32 letters and digits (the shape Better Auth makes). Only the row's token
 * changes: the session id, its academy, its factor stamp and its expiry stay, so other tabs and
 * every request after it keep working once the browser holds the new cookie. The old token is
 * refused at once (Better Auth finds sessions by token). A request already in flight with the old
 * token gets a clean `unauthenticated` and the API client's retry carries the new one.
 *
 * Behind the platform flag `identity.sessionRotation` (a kill switch: on in development and
 * staging, OFF in production until its staging run; never in an all-on list). Off, or unreadable:
 * no token is replaced and no session is marked; a mark left from before still answers the
 * rotation endpoint, which clears it.
 *
 * Each rotation is a `session.rotated` security event (the reason word only, never a token). A
 * rotation that finds no live session (ended meanwhile) changes nothing and the answer carries no
 * token. Never applied to a refresh-bound session (ACA-2783): its token is already refused and the
 * app's refresh rotates its credential.
 */

/**
 * What an answer that may rotate the caller's token carries. `Set-Cookie` is always present: a
 * cookie session's new session cookie, or a harmless already-expired cookie of another name when
 * nothing rotated or the caller is not a cookie session (the generated client of a non-browser
 * caller refuses an answer without the header, as signup's does). The browser stores it; nothing
 * reads it. Optional in the type only, so the API contract's own shapes still fit the wire: every
 * answer sets it (`rotateCallerSession` never returns without one).
 */
export interface RotatedCredential {
  setCookie?: Header<"Set-Cookie">;
  /**
   * A bearer app's new session token (the frozen desktop console, the phone app on its session
   * token). Only for a caller that authenticated with a bearer token or a JWT, never for a cookie
   * session (whose token a page must never read). The API client hands it to the app's token store.
   */
  sessionToken?: string;
}

/** The `Set-Cookie` sent when no session cookie is set (lib/session-credential.ts, shared with tenancy). */
export { NO_ROTATION_COOKIE };

export const SESSION_ROTATION_FLAG = "identity.sessionRotation";

const FLAG_CACHE_MS = 30_000;
let flagCache: { on: boolean; at: number } | null = null;

async function readSessionRotationFlag(): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const answer = await config.platformCapabilityFlag({ key: SESSION_ROTATION_FLAG });
    flagCache = { on: answer.on, at: Date.now() };
    return answer.on;
  } catch (e) {
    warn("session rotation: flag unreadable; tokens are not replaced", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const sessionRotationGate: { flag: () => Promise<boolean> } = {
  flag: readSessionRotationFlag,
};

/** A new session token, as Better Auth makes them. */
export function newSessionToken(): string {
  return generateRandomString(32, "a-z", "A-Z", "0-9");
}

/**
 * Replace one live session's token; null when the session is gone, expired, refresh-bound or not
 * this user's. Clears the "rotation due" mark in the same write.
 */
export async function rotateSession(
  sessionId: string,
  userUuid: string,
  reason: RotationReason,
): Promise<{ token: string; expiresAt: Date } | null> {
  const token = newSessionToken();
  const row = await db.queryRow<{ expiresAt: Date }>`
    UPDATE "session" SET token = ${token}, "rotateDue" = false, "updatedAt" = now()
    WHERE id = ${sessionId} AND "userId" = ${userUuid} AND "expiresAt" > now()
      AND "refreshBound" IS NOT TRUE
    RETURNING "expiresAt"`;
  if (!row) return null;
  // The old token is already dead: a security event that fails to record must not lose the only
  // token the client can still be handed (a signed-out member, ACA-2769 halfway failure).
  await recordSecurityEvent({
    action: "session.rotated",
    actorId: toPublicId("user", userUuid),
    details: { reason },
  }).catch((e: unknown) =>
    warn("session rotation: security event not recorded", {
      reason,
      error: e instanceof Error ? e.name : "error",
    }),
  );
  return { token, expiresAt: new Date(row.expiresAt) };
}

/** The `Set-Cookie` for a session cookie holding `token`, signed and named as Better Auth does. */
export async function sessionCookieFor(token: string, expiresAt: Date, now = Date.now()) {
  const ctx = await getAuth().$context;
  const cookie = ctx.authCookies.sessionToken;
  return sessionCookieHeader({
    name: cookie.name,
    signedValue: `${token}.${await makeSignature(token, ctx.secret)}`,
    attributes: cookie.attributes,
    maxAgeSeconds: (expiresAt.getTime() - now) / 1000,
  });
}

/** Rotate the caller's own session token and say how the client gets the new one. */
export async function rotateCallerSession(
  a: Pick<AuthData, "method" | "sessionRef" | "actingFor" | "userID">,
  reason: RotationReason,
): Promise<RotatedCredential> {
  const carrier = rotationCarrier(a);
  const sessionId = sessionIdOf(a);
  if (!carrier || !sessionId) return { setCookie: NO_ROTATION_COOKIE };
  // The kill switch stops the rotations a request does on the side; the rotation endpoint, asked
  // for on purpose (a marked session), always answers.
  if ((reason === "step_up" || reason === "tenant_switch") && !(await sessionRotationGate.flag()))
    return { setCookie: NO_ROTATION_COOKIE };
  // Everything that can fail before the cookie is made is done before the token is replaced, so a
  // rotation never leaves the member with a dead old token and no new one (ACA-2769).
  if (carrier === "cookie") await getAuth().$context;
  const rotated = await rotateSession(sessionId, fromPublicId("user", a.userID), reason);
  if (!rotated) return { setCookie: NO_ROTATION_COOKIE };
  if (carrier === "token") return { setCookie: NO_ROTATION_COOKIE, sessionToken: rotated.token };
  return { setCookie: await sessionCookieFor(rotated.token, rotated.expiresAt) };
}

interface RotateRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
}

interface RotateResponse extends RotatedCredential {
  rotated: boolean;
}

/**
 * `POST /identity/me/session/rotate` — swap this session's token for a new one. The API clients
 * call it when a request is refused with `session_rotation_due` (a role changed since the token
 * was issued), then send that request again. Any session may call it; one that is not marked is
 * rotated too (harmless, and recorded). Tagged so a marked or locked session still reaches it.
 * Naturally safe to repeat: each call rotates the token the request carried, which the previous
 * call already replaced, so a replay with the old token never authenticates.
 */
export const rotateMySession = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/identity/me/session/rotate",
    tags: ["personal", "lock-open", "session-rotate"],
    sensitive: true,
  },
  async (_req: RotateRequest): Promise<RotateResponse> =>
    guard(async () => {
      const a = caller();
      if (a.actingFor)
        throw coded.permissionDenied(
          "identity_not_available_in_support_session",
          "not available in a support session",
        );
      if (!rotationCarrier(a))
        throw coded.failedPrecondition(
          "identity_sign_in_again_to_confirm",
          "sign in again to confirm",
        );
      const credential = await rotateCallerSession(
        a,
        a.sessionRotationDue ? "role_change" : "requested",
      );
      if (credential.setCookie === NO_ROTATION_COOKIE && !credential.sessionToken)
        throw coded.unauthenticated(
          "identity_session_has_ended_sign_in_again",
          "the session has ended; sign in again",
        );
      return { rotated: true, ...credential };
    }),
);

/**
 * Mark every live session of the member for rotation (a role given or taken). Impersonation
 * Sessions are left alone (their grant decides); refresh-bound sessions too (their token is dead).
 * Every academy's sessions: a console tab may act in this academy through its host hint while the
 * session's own academy is another.
 */
export async function markRotationDue(userId: string): Promise<number> {
  const uuid = userId.startsWith("usr_") ? fromPublicId("user", userId) : null;
  if (!uuid) return 0;
  const rows = await db.queryAll<{ id: string }>`
    UPDATE "session" SET "rotateDue" = true
    WHERE "userId" = ${uuid} AND "expiresAt" > now() AND "impersonationId" IS NULL
      AND "refreshBound" IS NOT TRUE AND "rotateDue" IS NOT TRUE
    RETURNING id`;
  return rows.length;
}

/** iam's `grant-changed`: a role was given or taken; the member's tokens are replaced on next use. */
export async function onGrantChangedRotate(e: GrantChangedV1): Promise<void> {
  if (e.version !== 1 || !(await sessionRotationGate.flag())) return;
  await markRotationDue(e.userId);
}

export const _rotateOnGrantChange = new Subscription(
  grantChanged,
  "identity-session-rotate-on-grant",
  { handler: onGrantChangedRotate },
);
