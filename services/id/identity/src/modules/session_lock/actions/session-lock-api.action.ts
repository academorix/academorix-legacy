import { api, type Header } from "encore.dev/api";

import { caller } from "#lib/authz";
import { guard } from "#lib/errors";
import { idleLockMinutesFor, lockMemberSession } from "../services/session-lock.service";
import { recordLockEvent } from "../events/session-lock-events.event";
import { lockReasonOf } from "../functions/session-lock-rule.function";
import { sessionIdOf } from "../../identity/actions/session-ref";

/*
 * The member session lock's two endpoints (console; Ops locks through
 * POST /identity/me/operator-session/lock, which writes the same mark). Both are `lock-open`:
 * a locked session reads its state and may lock again.
 *
 *   GET  /identity/me/session-lock   { locked, idleLockMinutes }: whether this session is locked
 *                                     (the authHandler's answer) and the academy's idle lock
 *   POST /identity/me/session-lock   lock this session now ({ reason: "manual" | "idle" })
 *
 * Unlocking is a step-up on the same session (POST /identity/me/step-up, /step-up/code, or
 * /step-up/passkey/*): a factor proved after the lock lifts it. Anyone may lock their own session;
 * an API key and an Impersonation Session have nothing to lock (`locked: false`). Naturally
 * idempotent (the key is accepted so the write hooks stay uniform).
 */

export interface SessionLockStatus {
  /** This session is locked: only unlocking, signing out and reading the session answer. */
  locked: boolean;
  /** The active academy's idle lock in minutes (5 to 60; 15 without an academy). */
  idleLockMinutes: number;
}

export const mySessionLock = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me/session-lock",
    tags: ["personal", "lock-open"],
  },
  async (): Promise<SessionLockStatus> =>
    guard(async () => {
      const a = caller();
      return {
        locked: a.sessionLocked === true,
        idleLockMinutes: await idleLockMinutesFor(a.tenantID),
      };
    }),
);

interface LockSessionRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  /** Why: the person pressed Lock (`manual`, the default) or the app's idle timer fired. */
  reason?: string;
}

export const lockMySession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/session-lock",
    tags: ["personal", "lock-open"],
  },
  async (req: LockSessionRequest): Promise<{ locked: boolean }> =>
    guard(async () => {
      const a = caller();
      const sessionId = sessionIdOf(a);
      if (a.actingFor || !sessionId || a.method === "api_key") return { locked: false };
      const at = await lockMemberSession(sessionId, a.secondFactorAt);
      await recordLockEvent(a, "session.locked", lockReasonOf(req.reason), at);
      return { locked: true };
    }),
);
