import { describe, expect, it } from "vitest";

import {
  MARK_S,
  OPENING_PACE,
  cutIndexAt,
  easeInOut,
  easeOut,
  openingFrame,
  openingSchedule,
  openingState,
} from "../core/opening";

const ms = (s: number) => Math.round(s * 1000);

describe("the opening's timeline, shared by the desktop, the web and the phone", () => {
  it("ten sports: the beats the phone's boards caption (0 … 1670 ms), the gather, landing, end", () => {
    const s = openingSchedule(10);
    expect(s.cuts.map(ms)).toEqual([0, 230, 449, 657, 853, 1039, 1213, 1377, 1529, 1670]);
    expect(ms(s.gather)).toBe(1800);
    expect(ms(s.landing)).toBe(1800 + OPENING_PACE.gatherMs);
    expect(ms(s.end)).toBe(2420 + OPENING_PACE.holdMs);
  });

  it("frames: a cut, then the gather, then done", () => {
    const s = openingSchedule(10);
    expect(openingFrame(s, -0.1)).toEqual({ phase: "cut", index: 0 });
    expect(openingFrame(s, 0.24)).toEqual({ phase: "cut", index: 1 });
    expect(openingFrame(s, 1.8)).toEqual({ phase: "gather" });
    expect(openingFrame(s, s.end)).toEqual({ phase: "done" });
    expect(cutIndexAt([], 1)).toBe(0);
  });

  it("the state: ring and mark eased, the mark settles exactly at the landing, then rest", () => {
    const s = openingSchedule(10);
    expect(openingState(s, s.gather)).toEqual({ phase: "gather", ring: 0, mark: 0 });
    const late = openingState(s, s.landing - 0.0001);
    expect(late).toMatchObject({ phase: "gather" });
    expect(late.phase === "gather" ? Math.min(late.ring, late.mark) : 0).toBeGreaterThan(0.99);
    expect(openingState(s, s.landing - MARK_S - 0.001)).toMatchObject({ phase: "gather", mark: 0 });
    expect(openingState(s, s.landing)).toEqual({ phase: "rest" });
    expect(openingState(s, s.end)).toEqual({ phase: "done" });
  });

  it("the curves: slow-fast-slow for the ring, fast-then-settle for the mark", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBeCloseTo(0.5);
    expect(easeInOut(1)).toBe(1);
    expect(easeOut(0)).toBe(0);
    expect(easeOut(0.5)).toBeGreaterThan(0.5);
    expect(easeOut(1)).toBe(1);
  });
});
