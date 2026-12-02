import type { AuthMethod } from "../../../../../../platform/service-kit/auth-data";
import {
  revokedEverywhere,
  revokedInAcademy,
  type RevocationStamps,
} from "./token-revocation-rule";

/*
 * Whether a long-lived connection's credential still stands (ACA-2769, CTO 1 Dec): the rule behind
 * `identity.connectionLive` (connection-live.ts reads the facts). A socket's AuthData was resolved
 * once, at the handshake; the owning service (site-sync, studio-sync, the Assistant chat) asks
 * again before each write batch, at most every 60 s (services/platform/service-kit/realtime/sync-socket.ts).
 *
 * Refused, in this order (the first that applies names the reason; every reason refuses):
 *
 *   account_ended     the account is gone, marked for deletion, erased or merged into another
 *   support_ended     an Impersonation Session whose support grant ended (revoked, expired or
 *                     exited), read from the Support Service uncached; it is answered as soon as
 *                     support says so, without waiting on the other facts (g2)
 *   key_revoked       an API key that was revoked or expired (rotation revokes the old key)
 *   session_ended     the session the socket rides (cookie, bearer token, or the session a JWT
 *                     was minted from) is gone or expired, or its refresh family ended (sign-out,
 *                     "sign out everywhere", a password reset, deletion, removal all end it), or
 *                     its sealed handle does not open (`sessionCheckOf`)
 *   membership_ended  no active membership in the socket's academy (removed, left, deprovisioned)
 *   revoked_before    a revoked-before stamp (token-revocation.ts) newer than the credential: every
 *                     academy (never for an API key, which belongs to its academy) or the socket's
 *                     own academy
 */

/** Why a connection's credential no longer stands. */
export type ConnectionRefusal =
  | "account_ended"
  | "support_ended"
  | "key_revoked"
  | "session_ended"
  | "membership_ended"
  | "revoked_before";

/** What identity read about one connection, now. */
export interface ConnectionFacts {
  /** The account exists and is not marked for deletion, erased or merged away. */
  account: boolean;
  /** An Impersonation Session that is still active; null = not one. */
  support: boolean | null;
  /** The API key is live; null = the credential is not a key. */
  key: boolean | null;
  /**
   * The session the credential is (or was minted from) is live; null = none to check (see
   * `sessionCheckOf`: a handle that does not open is false, never null).
   */
  session: boolean | null;
  /** A revoked-before stamp covers the credential. */
  stamped: boolean;
  /** An active membership in the socket's academy. */
  member: boolean;
}

/** The refusal, or null while the credential stands. */
export function judgeConnection(f: ConnectionFacts): ConnectionRefusal | null {
  if (!f.account) return "account_ended";
  if (f.support === false) return "support_ended";
  if (f.key === false) return "key_revoked";
  if (f.session === false) return "session_ended";
  if (!f.member) return "membership_ended";
  if (f.stamped) return "revoked_before";
  return null;
}

/**
 * How a connection's session is judged, from its credential alone (ACA-2769 v1, fixing the promo2
 * train's fail-closed rule, which refused every credential without a handle):
 *
 *   row     the credential names a session (its sealed handle opened): that row and its refresh
 *           family decide;
 *   refused the credential carries a handle that does not open (tampered, sealed under another
 *           key, made up, not a string, empty), or is a cookie with no handle (a cookie is a
 *           session): `session_ended`;
 *   none    the credential has no session, and its other facts decide (account, membership,
 *           support, key, revoked-before stamps; never waved through): an API key (its key is
 *           checked), a JWT with no `sid` (the authHandler accepts one and checks no session for
 *           it, token-revocation.ts; Better Auth's jwt plugin always sets `sid`, so none is minted
 *           today), or AuthData a service built for a member with no sign-in, method `bearer`
 *           (identity member-auth.ts, OAuth standing.ts).
 *
 * Only the authHandler, member-auth and OAuth standing make AuthData for a member; the authHandler
 * seals every session it resolved, so "no handle" is never a session that lost its handle.
 */
export type SessionCheck =
  | { kind: "row"; sessionId: string }
  | { kind: "refused" }
  | { kind: "none" };

/** The session check for one credential; `open` is identity's (session-ref.ts `openSessionRef`). */
export function sessionCheckOf(
  c: { method: AuthMethod; sessionRef?: unknown },
  open: (ref: string) => string | null,
): SessionCheck {
  if (c.method === "api_key") return { kind: "none" };
  if (c.sessionRef === null || c.sessionRef === undefined)
    return c.method === "jwt" || c.method === "bearer" ? { kind: "none" } : { kind: "refused" };
  const id = typeof c.sessionRef === "string" ? open(c.sessionRef) : null;
  return id ? { kind: "row", sessionId: id } : { kind: "refused" };
}

/**
 * The `session` fact: null when there is none to check, false for a refused handle or a row that is
 * gone, expired or whose refresh family ended, true for a live one.
 */
export function sessionFactOf(
  check: SessionCheck,
  row: { familyLive: boolean } | null | undefined,
): boolean | null {
  if (check.kind === "none") return null;
  if (check.kind === "refused") return false;
  return !!row && row.familyLive === true;
}

/**
 * Whether a stamp covers the credential: the every-academy stamp (not for an API key) or the
 * socket's academy's own. `issuedAt` is when the credential was issued (the session row's or the
 * key's creation, exactly as the authHandler judges them) or, for a JWT whose `iat` is not in
 * AuthData, when the connection opened: a stamp written after the socket opened always covers it.
 * Null = unknown: any stamp covers it (token-revocation-rule.ts `issuedBefore`).
 */
export function stampedSince(
  stamps: RevocationStamps,
  c: { apiKey: boolean; issuedAt: number | null; tenantUuid: string | null },
): boolean {
  if (!c.apiKey && revokedEverywhere(stamps, c.issuedAt)) return true;
  return revokedInAcademy(stamps, c.issuedAt, c.tenantUuid);
}

/**
 * The longest identity waits for the Support Service's answer about an acting-for socket. Shorter
 * than the socket guard's own ask timeout (15 s), so a hung support service answers "ended"
 * (final) rather than "unavailable" (which the guard's outage grace could ride out).
 */
export const SUPPORT_READ_TIMEOUT_MS = 5_000;

/** The part of the Support Service's answer about an Impersonation Session the rule reads. */
export interface SupportContextRead {
  /** The session's grant is still active (not revoked, not expired, the session not exited). */
  active: boolean;
  /** The Impersonated Member (`usr_…`); null when inactive. */
  memberUserId: string | null;
}

/**
 * The `support` fact for one connection (ACA-2769 g2): null when it is not an Impersonation
 * Session; otherwise whether its grant still stands for this member, read through `read` (the
 * Support Service, uncached). Fails closed: an error, or no answer within `timeoutMs`, is false.
 *
 * @param a - The connection's member and Acting-For Marker (from the stream's AuthData).
 * @param read - Reads the Support Service's context for an impersonation id, now.
 * @param timeoutMs - How long to wait for `read` (default SUPPORT_READ_TIMEOUT_MS).
 * @returns null (not support access), true (the grant stands) or false (ended, or unknown).
 */
export async function supportStands(
  a: { userID: string; actingFor?: { sessionID: string } | null },
  read: (impersonationId: string) => Promise<SupportContextRead>,
  timeoutMs: number = SUPPORT_READ_TIMEOUT_MS,
): Promise<boolean | null> {
  if (!a.actingFor) return null;
  const impersonationId = a.actingFor.sessionID;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([
      read(impersonationId).then((ctx) => ctx.active && ctx.memberUserId === a.userID),
      late,
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The time a JWT socket is judged by: when it opened, never later than now (a time in the future
 * would let a later stamp through), and unknown when it is not a time.
 */
export function openedAtOf(openedAt: unknown, now: number): number | null {
  if (typeof openedAt !== "number" || !Number.isFinite(openedAt) || openedAt <= 0) return null;
  return Math.min(openedAt, now);
}
