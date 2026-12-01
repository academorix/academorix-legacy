// Academorix file contract:
// Purpose: where the tracking jobs register the step that moves a match's tracking file on (a rewrite owed, a recompute wanted), so the signed worker protocol and the match pipeline can ask for it without importing the module that runs jobs through them.
// Boundary: one registered function; no Encore runtime of its own, no database; unregistered, nothing runs here and the 10-minute tick does the work (it is the same function).
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { warn } from "encore.dev/log";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";

/** Move one match's tracking file on: submit an owed rewrite or a wanted recompute, or delete it. */
export type TrackingTick = (tenantId: string, matchId: string) => Promise<void>;

let registered: TrackingTick | null = null;

/** Register the tick (tracking-jobs.ts, once at module load). */
export function registerTrackingTick(fn: TrackingTick): void {
  registered = fn;
}

/** After a match's result is loaded: its search entries and, for a fake-runner match, the shared windows. */
export type TrackingAfterResult = (
  a: AuthData & { tenantID: string },
  matchId: string,
) => Promise<void>;

let afterResult: TrackingAfterResult | null = null;

/** Register the after-result step (tracking-jobs.ts, once at module load). */
export function registerTrackingAfterResult(fn: TrackingAfterResult): void {
  afterResult = fn;
}

/** The after-result step; best effort (a failure never fails the analysis). */
export async function trackingAfterResult(
  a: AuthData & { tenantID: string },
  matchId: string,
): Promise<void> {
  if (!afterResult) return;
  try {
    await afterResult(a, matchId);
  } catch (e) {
    warn("video: data platform step after the result failed", {
      match: matchId,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
  }
}

/** Ask for the tick now; best effort (the cron runs the same step every 10 minutes). */
export async function trackingTick(tenantId: string, matchId: string): Promise<void> {
  if (!registered) return;
  try {
    await registered(tenantId, matchId);
  } catch (e) {
    warn("video: tracking step deferred to the tick", {
      match: matchId,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
  }
}
