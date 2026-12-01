import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { db } from "../../../database/database";
import {
  checkEnforced,
  flagReading,
  SWITCH_CACHE_MS,
  TOKEN_REVOCATION_CHECK_FLAG,
  type CheckPause,
  type FlagRead,
} from "./token-revocation-switch-rule";

/*
 * The revoked-before check's switch, read side (ACA-2919 kill switch, CTO FIG-88 30 Nov): the rule
 * is token-revocation-switch-rule.ts, the writes are token-revocation-switch-api.ts. The authHandler
 * asks `tokenRevocationCheckEnforced` (token-revocation.ts `checkCredentialLive`); the flag and the
 * incident pause are read at most every 5 s per instance. A flag the store can't answer keeps the
 * last good reading, else the check runs; a pause that can't be read counts as none (the check on).
 * No session import here: the authHandler reaches this file, so it must not reach back to it.
 */

/** This instance's stale-while-error answers since it started (token-revocation.ts), per cache. */
const staleReads = { stamps: 0, session: 0 };

/** Count one stale answer; the new count goes into its log line. */
export function noteStaleRead(read: "stamps" | "session"): number {
  staleReads[read] += 1;
  return staleReads[read];
}

let flagCache: { on: boolean; at: number } | null = null;
let lastGoodFlag: boolean | null = null;
let pauseCache: { pause: CheckPause | null; at: number } | null = null;

const fresh = (c: { at: number } | null, now: number) =>
  c !== null && now >= c.at && now - c.at < SWITCH_CACHE_MS;

/** The flag as this instance acts on it: the store's answer, else its last good one, else on. */
export async function readFlag(now: number): Promise<boolean> {
  if (fresh(flagCache, now)) return (flagCache as { on: boolean }).on;
  let read: FlagRead = { ok: false };
  try {
    const r = await config.platformCapabilityFlag({ key: TOKEN_REVOCATION_CHECK_FLAG });
    // "defaults" = the store could not be read: never taken as a decision to switch off.
    if (r.source === "store") read = { ok: true, on: r.on };
  } catch (e) {
    warn("token revocation check: flag unreadable", {
      error: e instanceof Error ? e.name : "error",
    });
  }
  const { on, stale } = flagReading(read, lastGoodFlag);
  if (read.ok) lastGoodFlag = read.on;
  else if (stale) warn("token revocation check: flag store unanswered; kept", { on });
  flagCache = { on, at: now };
  return on;
}

export const PAUSE_COLUMNS = `id::text AS id, paused_at AS "pausedAt", resumes_at AS "resumesAt"`;

export interface PauseRow {
  id: string;
  pausedAt: Date;
  resumesAt: Date;
}

export const pauseOf = (r: PauseRow | null): CheckPause | null =>
  r
    ? {
        id: r.id,
        pausedAt: new Date(r.pausedAt).getTime(),
        resumesAt: new Date(r.resumesAt).getTime(),
      }
    : null;

/** The pause holding now, if any. A pause that can't be read counts as none (the check on). */
export async function readPause(now: number): Promise<CheckPause | null> {
  if (fresh(pauseCache, now)) return (pauseCache as { pause: CheckPause | null }).pause;
  let pause: CheckPause | null = null;
  try {
    pause = pauseOf(
      await db.rawQueryRow<PauseRow>(
        `SELECT ${PAUSE_COLUMNS} FROM token_revocation_check_pauses
          WHERE resumed_at IS NULL AND resumes_at > now()
          ORDER BY paused_at DESC LIMIT 1`,
      ),
    );
  } catch (e) {
    warn("token revocation check: pause unreadable; the check stays on", {
      error: e instanceof Error ? e.name : "error",
    });
  }
  pauseCache = { pause, at: now };
  return pause;
}

/**
 * Whether the authHandler runs the revoked-before check now (token-revocation.ts
 * `checkCredentialLive`): the flag on and no incident pause holding. Cached 5 s per instance.
 */
export async function tokenRevocationCheckEnforced(now = Date.now()): Promise<boolean> {
  const [flagOn, pause] = await Promise.all([readFlag(now), readPause(now)]);
  return checkEnforced({ flagOn, pause, now });
}

/** Test seam: forget this instance's flag reading and pause. */
export function forgetTokenRevocationSwitch(): void {
  flagCache = null;
  lastGoodFlag = null;
  pauseCache = null;
}

/** Drop this instance's pause reading (a pause was just written or ended here). */
export function forgetPauseReading(): void {
  pauseCache = null;
}

/** This instance's stale-while-error answers since it started, per cache. */
export function staleReadCounts(): { stamps: number; session: number } {
  return { ...staleReads };
}
