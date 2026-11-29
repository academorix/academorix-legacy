import { toPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { db } from "./db";
import { touchRealmSession } from "./realm-policy";
import {
  memberIdleLimitMs,
  sessionClientOf,
  sessionIdleVerdict,
  sessionTokenIn,
  type SessionIdleFacts,
} from "./refresh-token-rule";
import { recordSecurityEvent } from "./security-events-store";
import { sessionMaxAgeHoursFor } from "./security-settings";

/*
 * Idle expiry for a member's own session (ACA-2783; rules in refresh-token-rule.ts). Judged where a
 * session credential comes in: the authHandler (auth.ts, a cookie or a session-token bearer) and
 * the /auth/* mount (api.ts, before Better Auth reads the credential, so an idle session can't mint
 * a JWT either). A member's session ends after 24 hours without a request on the web and in the
 * desktop app and 14 days on the phone, or sooner when an academy's session lifetime is shorter.
 * Operators keep their own 30-minute / 12-hour policy (operator-session.ts) and a realm-host session
 * its realm's (realm-policy.ts); a support session ends with its grant. A refresh family is judged
 * at its refresh (refresh-token-store.ts).
 *
 * Behind the platform flag `identity.sessionIdleExpiry` (on in development and staging, off in
 * production until its staging run): off, or a store that can't be read, and nothing is ended (the
 * activity is still recorded, so switching it on counts from real use). A failure never fails open
 * into a longer session than before: without the flag the old rules apply unchanged.
 */

/** The platform flag (packages/academorix/api/src/flags.ts). */
export const IDLE_EXPIRY_FLAG = "identity.sessionIdleExpiry";

const FLAG_CACHE_MS = 30_000;
let flagCache: { on: boolean; at: number } | null = null;

/** Forgets the cached reading (tests). */
export function resetIdleExpiryFlagCache(): void {
  flagCache = null;
}

async function readIdleExpiryFlag(): Promise<boolean> {
  if (flagCache && Date.now() - flagCache.at < FLAG_CACHE_MS) return flagCache.on;
  try {
    const answer = await config.platformCapabilityFlag({ key: IDLE_EXPIRY_FLAG });
    const on = answer.source === "store" && answer.on;
    flagCache = { on, at: Date.now() };
    return on;
  } catch (e) {
    warn("session idle expiry: flag unreadable; no session is ended for idleness", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const sessionIdleGate: { flag: () => Promise<boolean> } = { flag: readIdleExpiryFlag };

/** A session row as the idle rule needs it. */
export interface IdleSessionRow extends SessionIdleFacts {
  id: string;
  /** Better Auth's user id (a uuid). */
  userId: string;
}

/**
 * Judges a member's session for idleness at `now`: an idle one is deleted (its refresh families end
 * with it, migration 44) and `session.ended_by_policy` is recorded; a live one is marked active (at
 * most once a minute). Realm-host and support sessions are left to their own rules.
 */
export async function judgeSessionIdle(
  s: IdleSessionRow,
  now = Date.now(),
): Promise<"ok" | "ended"> {
  if (s.realmKind || s.impersonationId) return "ok";
  const lastActiveAt = s.lastActiveAt ? new Date(s.lastActiveAt).toISOString() : null;
  if (await sessionIdleGate.flag()) {
    const client = sessionClientOf(s.client);
    const limit = memberIdleLimitMs(client, await sessionMaxAgeHoursFor(s.userId));
    if (sessionIdleVerdict(s, limit, now) === "idle") {
      await db.exec`DELETE FROM "session" WHERE id = ${s.id}`.catch(() => undefined);
      await recordSecurityEvent({
        action: "session.ended_by_policy",
        subjectId: toPublicId("user", s.userId),
        details: { reason: "idle", client },
      });
      return "ended";
    }
  }
  void touchRealmSession(s.id, lastActiveAt);
  return "ok";
}

/**
 * The /auth/* mount's gate on a session credential (a session-token bearer or the session cookie):
 * `refuse` for a refresh-bound session (its token was traded for a family: only the family's
 * access JWT works now) and for a member session that went idle; `pass` otherwise, including when
 * the token names no session (Better Auth then answers as it always did).
 */
export async function sessionCredentialGate(headers: {
  authorization?: string | null;
  cookie?: string | null;
}): Promise<"pass" | "refuse"> {
  const token = sessionTokenIn(headers);
  if (!token) return "pass";
  const s = await db.queryRow<IdleSessionRow & { refreshBound: boolean }>`
    SELECT id, "userId", "client", "lastActiveAt", "realmKind", "impersonationId", "refreshBound"
    FROM "session" WHERE token = ${token}`;
  if (!s) return "pass";
  if (s.refreshBound) return "refuse";
  return (await judgeSessionIdle(s)) === "ended" ? "refuse" : "pass";
}
