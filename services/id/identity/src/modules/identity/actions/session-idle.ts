import { toPublicId } from "@academorix/db";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { touchRealmSession } from "../services/realm-policy.service";
import {
  memberIdleLimitMs,
  sessionClientOf,
  sessionIdleVerdict,
  type SessionIdleFacts,
} from "./refresh-token-rule";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import { sessionMaxAgeHoursFor } from "../../security/services/security-settings.service";

/*
 * Idle expiry for a member's own session (ACA-2783; rules in refresh-token-rule.ts). Judged where a
 * session credential comes in: the authHandler (auth.ts, a cookie or a session-token bearer) and
 * the /auth/* mount (api.ts, on the session Better Auth resolves, before the route runs, so an idle
 * session can't mint a JWT either). A member's session ends after 24 hours without a request on the
 * web and in the desktop app and 14 days on the phone, or sooner when an academy's session lifetime
 * is shorter.
 * Operators keep their own 30-minute / 12-hour policy (operator-session.ts) and a realm-host session
 * its realm's (realm-policy.ts); a support session ends with its grant. A refresh family is judged
 * at its refresh (refresh-token-store.ts).
 *
 * Behind the platform flag `identity.sessionIdleExpiry` (on in development and staging, off in
 * production until its staging run): off, or a store that can't be read, and nothing is ended (the
 * activity is still recorded, so switching it on counts from real use). A failure never fails open
 * into a longer session than before: without the flag the old rules apply unchanged.
 */

/** The platform flag (packages/academorix/api/src/core/flags.ts). */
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
 * with it, migration 51) and `session.ended_by_policy` is recorded; a live one is marked active (at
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

/** The credentials a request to the /auth/* mount carries, as Node read them. */
export interface MountCredentials {
  authorization?: string | null;
  cookie?: string | null;
}

/**
 * The session Better Auth itself resolves from these credentials, read the way its own routes read
 * them: its exact cookie name with the last duplicate winning and quotes stripped, and its bearer
 * plugin (a signed value checked on its first two dot-separated parts, a bare token signed for it).
 * Read through `auth.api.getSession`, the same session read every route's session middleware runs,
 * with the cookie cache bypassed and no refresh (the route that follows slides the session as it
 * always did). Null when the credentials name no live session. Never a re-parse of the headers: a
 * gate that read a different session from the one the route then serves would let a bound or idle
 * session through (ACA-2783 verify D1).
 */
async function resolvedSessionId(c: MountCredentials): Promise<string | null> {
  const headers = new Headers();
  if (c.authorization) headers.set("authorization", c.authorization);
  if (c.cookie) headers.set("cookie", c.cookie);
  const s = await getAuth().api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  return s?.session.id ?? null;
}

/** The mount's answer: go on to Better Auth, refuse (401), or the session could not be read (503). */
export type CredentialVerdict = "pass" | "refuse" | "unavailable";

/**
 * The /auth/* mount's gate on a session credential (a session-token bearer or the session cookie),
 * judged on the session Better Auth resolves from the request (`resolvedSessionId`): `refuse` for a
 * refresh-bound session (its token was traded for a family: only the family's access JWT works
 * now) and for a member session that went idle; `pass` otherwise, including when the credentials
 * name no session (Better Auth then answers as it always did). A session that can't be read is
 * `unavailable`, never a pass.
 */
export async function sessionCredentialGate(c: MountCredentials): Promise<CredentialVerdict> {
  if (!c.authorization && !c.cookie) return "pass";
  try {
    const id = await resolvedSessionId(c);
    if (!id) return "pass";
    const s = await db.queryRow<IdleSessionRow & { refreshBound: boolean }>`
      SELECT id, "userId", "client", "lastActiveAt", "realmKind", "impersonationId", "refreshBound"
      FROM "session" WHERE id = ${id}`;
    if (!s) return "pass";
    if (s.refreshBound) return "refuse";
    return (await judgeSessionIdle(s)) === "ended" ? "refuse" : "pass";
  } catch (e) {
    warn("session credential gate: the session could not be read; refused for now", {
      error: e instanceof Error ? e.name : "error",
    });
    return "unavailable";
  }
}
