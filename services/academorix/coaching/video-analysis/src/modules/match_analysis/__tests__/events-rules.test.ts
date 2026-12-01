// Academorix file contract:
// Purpose: pins the rules an event edit must pass: kind, time, position and track.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { describe, expect, it } from "vitest";

import {
  kindReason,
  trackIsOurs,
  trackShapeReason,
  whenReason,
  whereReason,
} from "../functions/events-rules.function";

describe("event rules", () => {
  it("kind: only the shared kinds", () => {
    for (const k of ["sprint", "pass", "shot", "possession", "press"])
      expect(kindReason(k)).toBeNull();
    for (const k of ["header", "", "PASS", "GOAL", 3, null, undefined])
      expect(kindReason(k), String(k)).toMatch(/kind must be one of/);
  });

  it("kind: a coach may add or correct a goal or a save (G-10)", () => {
    expect(kindReason("goal")).toBeNull();
    expect(kindReason("save")).toBeNull();
  });

  it("time: whole milliseconds from 0, not past the end when the length is known", () => {
    expect(whenReason(5400, 0)).toBeNull();
    expect(whenReason(5400, 5_400_000)).toBeNull();
    expect(whenReason(5400, 5_400_001)).toMatch(/after the end/);
    expect(whenReason(null, 99_999_999)).toBeNull();
    expect(whenReason(undefined, 1)).toBeNull();
    // With no known length the 32-bit column is still the ceiling (no internal error on insert).
    expect(whenReason(null, 2_147_483_647)).toBeNull();
    expect(whenReason(null, 2_147_483_648)).toMatch(/after the end/);
    for (const bad of [-1, 1.5, Number.NaN, "12", null, undefined, Number.POSITIVE_INFINITY])
      expect(whenReason(5400, bad), String(bad)).toMatch(/whole number/);
  });

  it("position: a finite number from 0 to the pitch edge, the edge only when known", () => {
    expect(whereReason(0, "xM", 60)).toBeNull();
    expect(whereReason(60, "xM", 60)).toBeNull();
    expect(whereReason(60.01, "xM", 60)).toMatch(/outside the pitch/);
    expect(whereReason(-0.1, "yM", 40)).toMatch(/outside the pitch/);
    expect(whereReason(500, "xM", null)).toBeNull();
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, "10", null, undefined])
      expect(whereReason(bad, "yM", 40), String(bad)).toBe("yM must be a number of metres");
  });

  it("track: text or none, and only one of ours", () => {
    for (const t of ["t2", null, undefined]) expect(trackShapeReason(t)).toBeNull();
    for (const t of [2, {}, true]) expect(trackShapeReason(t)).toBe("trackId must be text or null");
    const ours = [{ trackId: "t2" }, { trackId: "t4" }];
    expect(trackIsOurs("t2", ours)).toBe(true);
    expect(trackIsOurs("t8", ours)).toBe(false);
    expect(trackIsOurs("", ours)).toBe(false);
  });
});
