import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { memberSessionLocks } from "../../../infra/cache";
import { db } from "../../../infra/database";
import {
  IDLE_LOCK_MINUTES,
  idleLockMinutesOf,
  lockMoment,
  sessionLockedNow,
} from "../functions/session-lock-rule.function";

/*
 * The member session lock (console and Ops, CTO 27 Nov 2026). The rule is session-lock-rule.ts;
 * this file holds its inputs and the academy's idle setting.
 *
 *   mark     per session, in the cluster cache (`identity/session-lock/:session`, as Ops keeps its
 *            operator lock): `lockedAt`. Written by POST /identity/me/session-lock (the console)
 *            and by POST /identity/me/operator-session/lock (Ops, beside its operator lock).
 *   proof    the session row's `secondFactorAt`, stamped by the step-up endpoints on the SAME
 *            session. Unlocking never mints a new session or revokes this one, so the session's
 *            academy (`activeTenantId`), every open tab and every request in flight carry on.
 *   fails    closed: a cache that can't be read reads as locked (the same rule as the Ops lock),
 *            and nothing but the `lock-open` endpoints answers until it can be read again.
 *
 * Read once per request by the authHandler (auth.ts) into `AuthData.sessionLocked`; the session
 * row is read only while a mark exists (a JWT carries no `secondFactorAt`).
 */

const ms = (v: Date | string | null | undefined): number | null => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

/** Lock the session now. Must reach the cache: a lock that silently did not happen is worse. */
export async function lockMemberSession(
  sessionId: string,
  secondFactorAt: string | null | undefined,
  now = Date.now(),
): Promise<number> {
  const lockedAt = lockMoment(now, ms(secondFactorAt));
  await memberSessionLocks.set({ session: sessionId }, { lockedAt });
  return lockedAt;
}

/** Whether the session is locked now (fails closed). */
export async function memberSessionLocked(
  s: { sessionId: string; secondFactorAt?: Date | string | null },
  now = Date.now(),
): Promise<boolean> {
  let lockedAt: number | null;
  try {
    lockedAt = (await memberSessionLocks.get({ session: s.sessionId }))?.lockedAt ?? null;
  } catch (e) {
    warn("session lock mark unreadable; the session reads as locked", {
      error: e instanceof Error ? e.message : String(e),
    });
    return true;
  }
  if (lockedAt === null) return false;
  let proof = ms(s.secondFactorAt);
  if (proof === null || proof <= lockedAt) {
    // The row is the truth: a JWT carries no stamp, and a stamp written a moment ago is there.
    const row = await db.queryRow<{ at: Date | null }>`
      SELECT "secondFactorAt" AS at FROM session WHERE id = ${s.sessionId}`;
    proof = ms(row?.at) ?? proof;
  }
  return sessionLockedNow({ lockedAt, secondFactorAt: proof }, now);
}

/** Test seam: forget a session's lock mark and the in-process setting cache. */
export async function forgetSessionLock(sessionId?: string): Promise<void> {
  idleCache.clear();
  if (sessionId) await memberSessionLocks.delete({ session: sessionId }).catch(() => undefined);
}

export const IDLE_LOCK_KEY = "security.idleLock.minutes";
const IDLE_TTL_MS = 60_000;
const idleCache = new Map<string, { at: number; minutes: number }>();

/**
 * The academy's idle lock in minutes (the setting `security.idleLock.minutes`, 5 to 60, default
 * 15), kept in-process for a minute. Without an academy, or while the Settings Service can't
 * answer, the last value read for it, else the default: the lock is never switched off.
 */
export async function idleLockMinutesFor(tenantId: string | null): Promise<number> {
  if (!tenantId) return IDLE_LOCK_MINUTES.default;
  const now = Date.now();
  const hit = idleCache.get(tenantId);
  if (hit && now - hit.at < IDLE_TTL_MS) return hit.minutes;
  let minutes = hit?.minutes ?? IDLE_LOCK_MINUTES.default;
  try {
    const r = await settings.tenantValues({ tenantIds: [tenantId], keys: [IDLE_LOCK_KEY] });
    minutes = idleLockMinutesOf(
      r.tenants.find((t) => t.tenantId === tenantId)?.values[IDLE_LOCK_KEY],
    );
  } catch (e) {
    warn("idle lock setting unavailable; the last value or the default applies", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  if (idleCache.size > 10_000) idleCache.clear();
  idleCache.set(tenantId, { at: now, minutes });
  return minutes;
}
