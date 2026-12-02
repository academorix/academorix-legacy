const MINUTE = 60_000;

/** The "past" range ends at the current minute, so the query key does not change every render. */
export function pastCutoffIso(nowMs: number): string {
  return new Date(Math.floor(nowMs / MINUTE) * MINUTE).toISOString();
}

/** The end of the "past" range with the inputs it was taken for (see `nextPastRange`). */
export interface PastRange {
  key: string;
  to: string;
}

/**
 * The "past" range end, refreshed exactly when the query inputs change (day, tab, month, child filter,
 * view) and kept otherwise, so the query key stays steady between changes. `nowMs` may be up to a
 * minute old (a clock tick), which the minute floor already allows for.
 */
export function nextPastRange(prev: PastRange, key: string, nowMs: number): PastRange {
  return prev.key === key ? prev : { key, to: pastCutoffIso(nowMs) };
}
