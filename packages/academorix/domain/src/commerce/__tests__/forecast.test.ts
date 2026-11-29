import { describe, expect, it } from "vitest";

import {
  backtestForecast,
  forecastCreditBurn,
  forecastSeries,
  forecastSessionFill,
} from "../forecast";

/** A seeded world: a deterministic generator, so the backtest is the same on every run. */
function seeded(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}
/** Weekly sessions used by a growing academy: +0.5 a week around 20, noise ±4. */
const growing = (seed: number) => {
  const r = seeded(seed);
  return Array.from({ length: 26 }, (_, t) => Math.round(20 + 0.5 * t + (r() * 8 - 4)));
};

describe("forecastSeries", () => {
  it("projects a straight line and never goes below zero", () => {
    expect(forecastSeries([2, 4, 6, 8], 2)).toEqual([10, 12]);
    expect(forecastSeries([6, 4, 2], 3)).toEqual([0, 0, 0]);
  });

  it("forecasts 0 for no history and the value itself for one point", () => {
    expect(forecastSeries([], 2)).toEqual([0, 0]);
    expect(forecastSeries([5], 1)).toEqual([5]);
  });

  it("only looks at the last window of periods", () => {
    expect(forecastSeries([100, 100, 1, 1, 1], 1, 3)).toEqual([1]);
  });
});

describe("backtestForecast (seeded world)", () => {
  it("beats the naive guess on a growing academy, averaged over seeds", () => {
    const runs = [1, 7, 42, 2026, 99, 5].map((s) => backtestForecast(growing(s)));
    const avg = (f: (r: (typeof runs)[number]) => number) =>
      runs.reduce((a, r) => a + f(r), 0) / runs.length;
    expect(runs.every((r) => r.points === 22)).toBe(true);
    expect(avg((r) => r.mae)).toBeLessThan(avg((r) => r.naiveMae));
  });

  it("beats the naive guess on a steady academy", () => {
    const r = seeded(3);
    const steady = Array.from({ length: 12 }, () => Math.round(14 + (r() * 4 - 2)));
    const b = backtestForecast(steady);
    expect(b.mae).toBeLessThan(b.naiveMae);
  });

  it("scores nothing without enough history", () => {
    expect(backtestForecast([3, 4])).toEqual({ mae: 0, naiveMae: 0, points: 0 });
  });
});

describe("forecastSessionFill", () => {
  it("caps the expectation at capacity and flags a filling slot", () => {
    const f = forecastSessionFill({ capacity: 12, recentBooked: [8, 9, 10, 11, 12] });
    expect(f).toEqual({ expectedBooked: 12, fillPercent: 100, likelyFull: true, basedOn: 5 });
  });

  it("has no fill percentage without a seat limit", () => {
    const f = forecastSessionFill({ capacity: null, recentBooked: [5, 5, 5] });
    expect(f).toEqual({ expectedBooked: 5, fillPercent: null, likelyFull: false, basedOn: 3 });
  });
});

describe("forecastCreditBurn", () => {
  it("reports weeks of cover at the current pace", () => {
    const f = forecastCreditBurn({ available: 40, weeklyConsumed: [10, 10, 10, 10], expiring: [] });
    expect(f.weeklyBurn).toBe(10);
    expect(f.weeksOfCover).toBe(4);
    expect(f.expectedExpiredUnits).toBe(0);
  });

  it("expects breakage when lots expire faster than they are used, earliest first", () => {
    // 5 a week: the lot expiring this week gets 5 of 8; the one in 3 weeks gets the next 15 of 20.
    const f = forecastCreditBurn({
      available: 28,
      weeklyConsumed: [5, 5, 5],
      expiring: [
        { units: 20, inWeeks: 3 },
        { units: 8, inWeeks: 0 },
      ],
    });
    expect(f.expectedExpiredUnits).toBe(3 + 5);
  });

  it("has no cover figure when nothing is being used", () => {
    const f = forecastCreditBurn({ available: 10, weeklyConsumed: [0, 0], expiring: [] });
    expect(f.weeksOfCover).toBeNull();
    expect(f.basedOn).toBe(2);
  });
});
