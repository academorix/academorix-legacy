import { describe, expect, it } from "vitest";

import {
  decideWindow,
  previousWeight,
  secondsToWindowEnd,
  slidingCount,
  slidingRetryAfter,
  windowIndex,
  windowSpent,
  type WindowRule,
} from "../rate-window";

/*
 * The limiter's window maths, without Encore (ACA-2136). A fixed window admits max at the end of
 * one window and max again at the start of the next; a sliding rule carries the previous window
 * over, weighted, so the burst across the boundary is refused.
 */

const HOUR = 3_600_000;
const RULE: WindowRule = { max: 20, windowMs: HOUR, sliding: true };
const FIXED: WindowRule = { max: 20, windowMs: HOUR };
/** A window boundary: the start of window `B / HOUR`. */
const B = 480_000 * HOUR;

/**
 * A model of the counter, the way `consume` drives it: count the hit in its window, read the
 * previous window's count (sliding only), decide, and take a refused sliding hit back off.
 */
function counter(rule: WindowRule) {
  const counts = new Map<number, number>();
  return (t: number) => {
    const w = windowIndex(t, rule.windowMs);
    const current = (counts.get(w) ?? 0) + 1;
    counts.set(w, current);
    const d = decideWindow(rule, current, rule.sliding ? (counts.get(w - 1) ?? 0) : 0, t);
    if (!d.allowed && rule.sliding) counts.set(w, current - 1);
    return d;
  };
}

/** Hits at the given times, then one more at `at`: every decision, in order. */
function simulate(rule: WindowRule, hits: number[], at: number) {
  const hit = counter(rule);
  return [...hits, at].map(hit);
}

describe("fixed windows (the default)", () => {
  it("admit max in a window and refuse the next hit until the window ends", () => {
    const d = simulate(FIXED, Array<number>(20).fill(B + 1_000), B + 2_000);
    expect(d.slice(0, 20).every((x) => x.allowed)).toBe(true);
    expect(d[20]).toEqual({ allowed: false, retryAfter: 3_598 });
  });

  it("let 2 × max through across a boundary: the burst sliding rules close", () => {
    const burst = [...Array<number>(20).fill(B - 1_000), ...Array<number>(19).fill(B + 1_000)];
    const d = simulate(FIXED, burst, B + 1_000);
    expect(d.every((x) => x.allowed)).toBe(true);
  });
});

describe("sliding rules (two-window check)", () => {
  it("weight the previous window by the share still inside the last windowMs", () => {
    expect(previousWeight(B, HOUR)).toBe(1);
    expect(previousWeight(B + HOUR / 4, HOUR)).toBe(0.75);
    expect(slidingCount(2, 20, B + HOUR / 2, HOUR)).toBe(12);
  });

  it("refuse the hit after max even when the burst straddles the boundary", () => {
    const d = simulate(RULE, Array<number>(20).fill(B - 1_000), B + 1_000);
    expect(d.slice(0, 20).every((x) => x.allowed)).toBe(true);
    // Carried over: 20 × (1 − 1 s / 1 h) = 19.994…, plus this hit: over 20. Retry when 20 × (1 −
    // e / 1 h) + 1 ≤ 20, i.e. 180 s into the window: 179 s from now.
    expect(d[20]).toEqual({ allowed: false, retryAfter: 179 });
  });

  it("does not round the carried part down (one hit just after the boundary stays refused)", () => {
    // 20 × (1 − 1 ms / 1 h) = 19.99999…; floor would read 19 and admit this hit.
    const d = simulate(RULE, Array<number>(20).fill(B - 1), B + 1);
    expect(d[20]!.allowed).toBe(false);
  });

  it("admit max within one window like a fixed rule when the previous window was quiet", () => {
    const d = simulate(RULE, Array<number>(19).fill(B + 5_000), B + 6_000);
    expect(d.every((x) => x.allowed)).toBe(true);
    expect(simulate(RULE, Array<number>(20).fill(B + 5_000), B + 6_000)[20]).toEqual({
      allowed: false,
      // The rest of this window, then 1 h / 20 = 180 s into the next.
      retryAfter: 3_594 + 180,
    });
  });

  it("admit at most max over any span of windowMs, and keep admitting a client that retries", () => {
    // One attempt every 30 s for 4 hours: never more than max admitted in any hour-long span,
    // and about max an hour overall (refused attempts are not carried into the next window).
    const step = 30_000;
    const hit = counter(RULE);
    const times = Array.from({ length: (4 * HOUR) / step }, (_, i) => B - HOUR + i * step);
    const admitted = times.filter((t) => hit(t).allowed);
    for (const start of times) {
      const inSpan = admitted.filter((t) => t >= start && t < start + HOUR).length;
      expect(inSpan).toBeLessThanOrEqual(RULE.max);
    }
    expect(admitted.length).toBeGreaterThanOrEqual(3 * RULE.max);
  });

  it("a fixed rule, by contrast, admits 2 × max inside one hour-long span", () => {
    const hit = counter(FIXED);
    const times = Array.from({ length: 80 }, (_, i) => B - 20 * 30_000 + i * 30_000);
    const admitted = times.filter((t) => hit(t).allowed);
    expect(admitted.filter((t) => t >= B - HOUR / 2 && t < B + HOUR / 2)).toHaveLength(40);
  });

  it("Retry-After is the first second a retry is admitted (and one second earlier is not)", () => {
    let checked = 0;
    for (const max of [1, 3, 5, 20])
      for (let admitted = 0; admitted <= max; admitted++)
        for (const previous of [0, 1, max - 1, max])
          for (const at of [B, B + 1, B + 1_000, B + HOUR / 3, B + HOUR - 1_000, B + HOUR - 1]) {
            const rule = { max, windowMs: HOUR, sliding: true };
            // This window holds `admitted`; the hit at `at` makes it admitted + 1.
            const d = decideWindow(rule, admitted + 1, previous, at);
            if (d.allowed) continue;
            checked++;
            // A retry `s` seconds later, with the refused hit taken back off.
            const retry = (s: number) => {
              const t = at + s * 1000;
              const ahead = windowIndex(t, HOUR) - windowIndex(at, HOUR);
              if (ahead === 0) return decideWindow(rule, admitted + 1, previous, t).allowed;
              if (ahead === 1) return decideWindow(rule, 1, admitted, t).allowed;
              return decideWindow(rule, 1, 0, t).allowed;
            };
            expect(d.retryAfter).toBeGreaterThanOrEqual(1);
            expect(retry(d.retryAfter), `${max}/${admitted}/${previous}/${at - B}`).toBe(true);
            // One second earlier is still refused (nothing earlier than 1 s is ever answered).
            const earlier = d.retryAfter > 1 ? retry(d.retryAfter - 1) : false;
            expect(earlier, `${max}/${admitted}/${previous}/${at - B}`).toBe(false);
          }
    expect(checked).toBeGreaterThan(50);
  });

  it("waits for the next window when this one already holds max", () => {
    // 20 admitted in this window (no previous): next window, 1 + 20 × (1 − e / 1 h) ≤ 20, so
    // e = 1 h / 20 = 180 s after the boundary.
    expect(slidingRetryAfter(20, 21, 0, B, HOUR)).toBe(3_600 + 180);
  });
});

describe("spent (miss-only limits)", () => {
  it("a sliding rule counts the previous window's misses, weighted", () => {
    // Just after the boundary 20 × 0.9997 is carried over: one more miss would not fit.
    expect(windowSpent(RULE, 0, 20, B + 1_000)).toBe(true);
    // Half an hour in, 10 are carried over: room again.
    expect(windowSpent(RULE, 0, 20, B + HOUR / 2)).toBe(false);
    expect(windowSpent(RULE, 9, 20, B + HOUR / 2)).toBe(false);
    expect(windowSpent(RULE, 10, 20, B + HOUR / 2)).toBe(true);
    expect(windowSpent(FIXED, 1, 20, B + 1_000)).toBe(false);
    expect(windowSpent(FIXED, 20, 0, B + 1_000)).toBe(true);
  });
});

describe("secondsToWindowEnd", () => {
  it("is the whole seconds left in the window, at least 1", () => {
    expect(secondsToWindowEnd(B, HOUR)).toBe(3_600);
    expect(secondsToWindowEnd(B + HOUR - 1, HOUR)).toBe(1);
    expect(secondsToWindowEnd(B + HOUR - 1_500, HOUR)).toBe(2);
  });
});
