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
 * Purpose: keep the check cheap, idempotent and gap-free; tested without a database.
 * Boundary: times and public ids only.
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
