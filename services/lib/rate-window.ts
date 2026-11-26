/*
 * Window maths for the shared limiter (`rate-limit.ts`). No Encore import, so plain Vitest tests
 * it (`rate-window.test.ts`).
 *
 * A fixed window lets a burst of 2 × max through across a boundary: max at the end of window N,
 * max again at the start of window N + 1 (ACA-2136). A rule with `sliding: true` also counts the
 * previous window, weighted by the share of it still inside the last `windowMs`:
 *
 *   count = current + previous × (1 − elapsed / windowMs)
 *
 * so no span of `windowMs` admits the 2 × max burst. The weighted part is compared unrounded:
 * rounding it down would let one extra hit through just after the boundary. A sliding rule counts
 * ADMITTED hits only (`consume` takes a refused hit back off the counter): otherwise a client that
 * keeps retrying would carry its refusals into the next window and never get its allowance back.
 */

export interface WindowRule {
  /** The allowance (already scaled, e.g. for the Worker egress bucket). */
  max: number;
  windowMs: number;
  /** Count the previous window too (two-window estimate); fixed windows otherwise. */
  sliding?: boolean;
}

export interface WindowDecision {
  allowed: boolean;
  /** Seconds until one more hit would be admitted, at least 1 (0 when allowed). */
  retryAfter: number;
}

/** Float slack, so a count that is exactly max after the weighting still counts as max. */
const EPSILON = 1e-9;

/** The index of the window `now` falls in. */
export const windowIndex = (now: number, windowMs: number): number => Math.floor(now / windowMs);

/** Milliseconds since the window `now` falls in began. */
const elapsedIn = (now: number, windowMs: number): number =>
  now - windowIndex(now, windowMs) * windowMs;

/** The weight the previous window carries at `now`: 1 at a boundary, falling to 0 at the next. */
export const previousWeight = (now: number, windowMs: number): number =>
  1 - elapsedIn(now, windowMs) / windowMs;

/** The two-window count: this window's hits plus the previous window's, weighted. */
export const slidingCount = (
  current: number,
  previous: number,
  now: number,
  windowMs: number,
): number => current + previous * previousWeight(now, windowMs);

/** Whether a count fits the allowance. */
export const withinMax = (count: number, max: number): boolean => count <= max + EPSILON;

const toSeconds = (ms: number): number => Math.max(1, Math.ceil(ms / 1000 - EPSILON));

/** Seconds until the window `now` falls in ends (at least 1). */
export const secondsToWindowEnd = (now: number, windowMs: number): number =>
  toSeconds(windowMs - elapsedIn(now, windowMs));

/**
 * Seconds until one more hit would be admitted under a sliding rule, if nothing else is counted
 * meanwhile. `current` is this window's count with the refused hit (which `consume` then takes
 * back off), `previous` the previous window's. The two-window count only falls with time, so the
 * answer is the first moment it fits: later in this window, as the previous window's weight
 * shrinks, or in the next window, where this window's admitted hits become the weighted part.
 */
export function slidingRetryAfter(
  max: number,
  current: number,
  previous: number,
  now: number,
  windowMs: number,
): number {
  const elapsed = elapsedIn(now, windowMs);
  const left = windowMs - elapsed;
  // Later in this window, `t` from now: current + previous × (1 − (elapsed + t) / windowMs) ≤ max.
  const room = max - current;
  if (room >= 0) {
    const t = previous <= room ? 0 : windowMs * (1 - room / previous) - elapsed;
    if (t < left) return toSeconds(t);
  }
  // In the next window, `e` into it: 1 + admitted × (1 − e / windowMs) ≤ max.
  const admitted = current - 1;
  const e = admitted <= max - 1 ? 0 : windowMs * (1 - (max - 1) / admitted);
  return toSeconds(left + e);
}

/**
 * Decide on a hit already counted: `current` is this window's count including it, `previous` the
 * previous window's (read only for a sliding rule; pass 0 otherwise). A refused hit on a sliding
 * rule is then taken back off the counter by the caller (see the note at the top).
 */
export function decideWindow(
  rule: WindowRule,
  current: number,
  previous: number,
  now: number,
): WindowDecision {
  if (!rule.sliding)
    return current <= rule.max
      ? { allowed: true, retryAfter: 0 }
      : { allowed: false, retryAfter: secondsToWindowEnd(now, rule.windowMs) };
  if (withinMax(slidingCount(current, previous, now, rule.windowMs), rule.max))
    return { allowed: true, retryAfter: 0 };
  return {
    allowed: false,
    retryAfter: slidingRetryAfter(rule.max, current, previous, now, rule.windowMs),
  };
}

/**
 * Whether the allowance is already spent, without counting a hit (miss-only limits): one more hit
 * would not fit. For a fixed rule that is current >= max, as before.
 */
export function windowSpent(
  rule: WindowRule,
  current: number,
  previous: number,
  now: number,
): boolean {
  const count = rule.sliding ? slidingCount(current, previous, now, rule.windowMs) : current;
  return !withinMax(count + 1, rule.max);
}
