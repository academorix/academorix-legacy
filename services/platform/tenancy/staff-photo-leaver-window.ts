/**
 * @file staff-photo-leaver-window.ts
 * @description The window of the staff-photo leaver check (ACA-2935), pure. The check
 * (`tenancy-staff-photo-leaver-check`, every 15 minutes) reads only the people whose role grants
 * changed since its last good run: the window is `(watermark, now - lag]`. The lag leaves a
 * `grant-changed` event that is merely in flight (iam's outbox relays leftovers every minute) to
 * its own handler, so the Ops alert means a real miss. With no watermark (first run, or the cache
 * lost it) the window reaches back past the last full reconciliation of the purge sweep
 * (`tenancy-staff-photo-purge`, every 6 hours), which already compared every row with iam.
 *
 * Who stays (`byStanding`) is iam's answer alone: a current member's photo is never taken down.
 * Each run logs one line of counts (`leaverCheckLog`), never a name or an id (CTO, ACA-2935 r2).
 *
 * Purpose: keep the check cheap, idempotent and gap-free; tested without a database.
 * Boundary: times and public ids in; counts only out to the log.
 * Runtime: any (no Encore import).
 * Governing contract: Linear ACA-2935 (CTO freeze promotion #4, privacy).
 */

/** How long the check leaves an event in flight to its own handler before counting it as lost. */
export const LEAVER_CHECK_LAG_MS = 2 * 60_000;

/**
 * How far back the check reads with no watermark: the purge sweep's full reconciliation runs every
 * 6 hours, so everything older has been compared with iam already; 30 minutes of margin.
 */
export const LEAVER_CHECK_FALLBACK_MS = 6.5 * 3_600_000;

/** One run's window, `(since, until]`. */
export interface LeaverWindow {
  since: Date;
  until: Date;
}

/**
 * The window to read now.
 *
 * @param now - the run's clock.
 * @param watermark - the end of the last good run's window (ISO), or nothing.
 * @returns the window, or null when it is empty (a run that came too soon after the last).
 */
export function leaverWindow(now: Date, watermark?: string | null): LeaverWindow | null {
  const until = new Date(now.getTime() - LEAVER_CHECK_LAG_MS);
  const mark = watermark ? new Date(watermark) : null;
  const since =
    mark && !Number.isNaN(mark.getTime())
      ? mark
      : new Date(until.getTime() - LEAVER_CHECK_FALLBACK_MS);
  return since < until ? { since, until } : null;
}

/**
 * The people to look at, per academy (each once, academies and people in a stable order).
 *
 * @param changes - (academy, person) pairs from iam.
 * @param only - when given, only these academies (tests).
 */
export function changesByAcademy(
  changes: readonly { tenantId: string; userId: string }[],
  only?: readonly string[],
): Map<string, string[]> {
  const keep = only ? new Set(only) : null;
  const out = new Map<string, Set<string>>();
  for (const c of changes) {
    if (keep && !keep.has(c.tenantId)) continue;
    const set = out.get(c.tenantId) ?? new Set<string>();
    set.add(c.userId);
    out.set(c.tenantId, set);
  }
  return new Map(
    [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([t, s]) => [t, [...s].sort()]),
  );
}

/**
 * The watermark to keep after a run: the window's end when every academy was checked, otherwise
 * none (the next run reads the same window again; the check is idempotent, so that is safe).
 *
 * @param window - the window this run read.
 * @param failed - academies whose check failed.
 */
export function nextWatermark(window: LeaverWindow, failed: number): string | null {
  return failed === 0 ? window.until.toISOString() : null;
}

/**
 * Split people by iam's answer now (`activeStaff`): `stay` hold a staff role here now, `gone` do
 * not. Only `gone` ever has a photo taken down, so a current member (a leaving date still in the
 * future, or no leaving date at all: iam counts both as active) is never in it. Each person once,
 * in the order given.
 *
 * @param userIds - the people looked at (public user ids).
 * @param staff - those of them iam says hold a staff role here now.
 */
export function byStanding(
  userIds: readonly string[],
  staff: ReadonlySet<string>,
): { stay: string[]; gone: string[] } {
  const ids = [...new Set(userIds)];
  return { stay: ids.filter((u) => staff.has(u)), gone: ids.filter((u) => !staff.has(u)) };
}

/**
 * What one run of the leaver check did: counts and a flag, nothing else. A type (not an interface)
 * so it is a log `FieldsObject` as it stands.
 */
export type LeaverCheckCounts = {
  /** Academies checked. */
  academies: number;
  /** Photos taken down because the person holds no staff role there now. */
  left: number;
  /** Photos shown again because the person is staff there again (within 30 days). */
  back: number;
  /** Academies whose check failed (the watermark then stays, and the next run reads again). */
  failed: number;
  /** Whether iam had more changes than one answer holds, so every academy was reconciled in full. */
  full: boolean;
};

/** The fields of the leaver check's run log, and only these (CTO ruling: counts only). */
export const LEAVER_CHECK_LOG_FIELDS = ["academies", "left", "back", "failed", "full"] as const;

/**
 * The leaver check's one log line per run: counts only, never a name or an id (no academy, person,
 * staff record or file). Built from a fixed list of fields, so anything else on the object passed
 * in (an id that slipped onto it) never reaches the log.
 *
 * @param c - the run's counts.
 */
export function leaverCheckLog(c: LeaverCheckCounts): LeaverCheckCounts {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    academies: n(c.academies),
    left: n(c.left),
    back: n(c.back),
    failed: n(c.failed),
    full: c.full === true,
  };
}
