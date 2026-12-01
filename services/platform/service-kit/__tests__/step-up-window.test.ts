import { describe, expect, it } from "vitest";

import { DEFAULT_STEP_UP_MINUTES, stepUpWindowMs, stillConfirmed } from "../step-up-window";

/*
 * One confirmation window (step-up-window.ts): the server counts a step-up for the realm's own
 * `stepUp.minutes`, as the apps do, never a hard-coded ten minutes that disagrees.
 */

const NOW = Date.parse("2026-11-28T12:00:00Z");
const ago = (minutes: number, seconds = 0) =>
  new Date(NOW - minutes * 60_000 - seconds * 1000).toISOString();

describe("the realm's stepUp.minutes is the window", () => {
  it("5 minutes: open at 4:59, closed at 5:01 (the server no longer allows 10)", () => {
    expect(stillConfirmed(ago(4, 59), 5, NOW)).toBe(true);
    expect(stillConfirmed(ago(5, 1), 5, NOW)).toBe(false);
    expect(stillConfirmed(ago(9), 5, NOW)).toBe(false);
  });

  it("30 minutes: open at 29 minutes (the server no longer refuses after 10), closed at 31", () => {
    expect(stillConfirmed(ago(11), 30, NOW)).toBe(true);
    expect(stillConfirmed(ago(29, 59), 30, NOW)).toBe(true);
    expect(stillConfirmed(ago(30, 1), 30, NOW)).toBe(false);
  });

  it("10 minutes when the realm says nothing, or says something invalid", () => {
    expect(DEFAULT_STEP_UP_MINUTES).toBe(10);
    for (const minutes of [undefined, null, 0, -5, Number.NaN]) {
      expect(stepUpWindowMs(minutes)).toBe(10 * 60_000);
      expect(stillConfirmed(ago(9, 59), minutes, NOW)).toBe(true);
      expect(stillConfirmed(ago(10, 1), minutes, NOW)).toBe(false);
    }
  });

  it("never longer than an hour", () => {
    expect(stepUpWindowMs(600)).toBe(60 * 60_000);
    expect(stillConfirmed(ago(61), 600, NOW)).toBe(false);
  });

  it("never a missing, unreadable or future stamp beyond a minute of skew", () => {
    expect(stillConfirmed(null, 30, NOW)).toBe(false);
    expect(stillConfirmed("soon", 30, NOW)).toBe(false);
    expect(stillConfirmed(new Date(NOW + 30_000).toISOString(), 30, NOW)).toBe(true);
    expect(stillConfirmed(new Date(NOW + 120_000).toISOString(), 30, NOW)).toBe(false);
  });
});
