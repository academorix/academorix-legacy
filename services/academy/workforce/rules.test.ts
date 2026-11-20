import { InvalidInputError } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  SHIFT_MAX_HOURS,
  cleanNote,
  containsWindow,
  countDays,
  dateRangesOverlap,
  datesBetween,
  haversineMeters,
  minutesOfDay,
  parseShiftWindow,
  weekdayOf,
  windowsOverlap,
} from "./rules";

describe("windowsOverlap", () => {
  const w = (s: number, e: number) => ({ start: s, end: e });
  it("is half-open: touching ends do not overlap", () => {
    expect(windowsOverlap(w(0, 10), w(10, 20))).toBe(false);
    expect(windowsOverlap(w(0, 10), w(9, 20))).toBe(true);
    expect(windowsOverlap(w(5, 6), w(0, 100))).toBe(true);
  });
  it("takes dates as well as numbers", () => {
    const a = { start: new Date("2026-11-20T08:00:00Z"), end: new Date("2026-11-20T10:00:00Z") };
    const b = { start: new Date("2026-11-20T10:00:00Z"), end: new Date("2026-11-20T12:00:00Z") };
    expect(windowsOverlap(a, b)).toBe(false);
  });
});

describe("haversineMeters", () => {
  const dubai = { lat: 25.2048, lng: 55.2708 };
  it("is zero for the same point and symmetric", () => {
    expect(haversineMeters(dubai, dubai)).toBe(0);
    const other = { lat: 25.2148, lng: 55.2708 };
    expect(haversineMeters(dubai, other)).toBeCloseTo(haversineMeters(other, dubai), 6);
  });
  it("0.01 degrees of latitude is about 1112 m", () => {
    const d = haversineMeters(dubai, { lat: dubai.lat + 0.01, lng: dubai.lng });
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1125);
  });
});

describe("minutesOfDay", () => {
  it("reads the minute of the day in the given zone", () => {
    const at = new Date("2026-11-20T20:30:00Z");
    expect(minutesOfDay(at)).toBe(20 * 60 + 30);
    expect(minutesOfDay(at, "Asia/Dubai")).toBe(30); // 00:30 next day
  });
});

describe("containsWindow", () => {
  it("an inner window inside or touching the outer one is contained", () => {
    expect(containsWindow({ from: 480, to: 1020 }, { from: 480, to: 1020 })).toBe(true);
    expect(containsWindow({ from: 480, to: 1020 }, { from: 500, to: 900 })).toBe(true);
    expect(containsWindow({ from: 480, to: 1020 }, { from: 470, to: 900 })).toBe(false);
    expect(containsWindow({ from: 480, to: 1020 }, { from: 500, to: 1030 })).toBe(false);
  });
});

describe("dates", () => {
  it("countDays is inclusive and refuses an end before the start", () => {
    expect(countDays("2026-11-20", "2026-11-20")).toBe(1);
    expect(countDays("2026-12-30", "2027-01-02")).toBe(4);
    expect(() => countDays("2026-11-21", "2026-11-20")).toThrow(InvalidInputError);
  });
  it("weekdayOf: 0 is Sunday", () => {
    expect(weekdayOf("2026-11-22")).toBe(0);
    expect(weekdayOf("2026-11-20")).toBe(5);
  });
  it("dateRangesOverlap is inclusive of both ends", () => {
    expect(
      dateRangesOverlap(
        { from: "2026-11-01", to: "2026-11-05" },
        { from: "2026-11-05", to: "2026-11-09" },
      ),
    ).toBe(true);
    expect(
      dateRangesOverlap(
        { from: "2026-11-01", to: "2026-11-04" },
        { from: "2026-11-05", to: "2026-11-09" },
      ),
    ).toBe(false);
  });
  it("datesBetween lists every date and caps at 366", () => {
    expect(datesBetween("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
    expect(() => datesBetween("2026-01-01", "2027-01-02")).toThrow(InvalidInputError);
    expect(datesBetween("2026-01-01", "2026-12-31")).toHaveLength(365);
  });
});

describe("parseShiftWindow", () => {
  it("parses a window, refuses an end not after the start and a shift over a day", () => {
    const ok = parseShiftWindow("2026-11-20T08:00:00Z", "2026-11-20T16:00:00Z");
    expect(ok.endsAt.getTime() - ok.startsAt.getTime()).toBe(8 * 3_600_000);
    expect(() => parseShiftWindow("2026-11-20T08:00:00Z", "2026-11-20T08:00:00Z")).toThrow(
      InvalidInputError,
    );
    expect(() => parseShiftWindow("2026-11-20T08:00:00Z", "2026-11-20T07:00:00Z")).toThrow(
      InvalidInputError,
    );
    expect(() => parseShiftWindow("2026-11-20T08:00:00Z", `2026-11-21T08:00:01Z`)).toThrow(
      InvalidInputError,
    );
    expect(SHIFT_MAX_HOURS).toBe(24);
    expect(() => parseShiftWindow("not a date", "2026-11-20T08:00:00Z")).toThrow(InvalidInputError);
  });
});

describe("cleanNote", () => {
  it("trims, turns blank into null and refuses text over the limit or a non-string", () => {
    expect(cleanNote(undefined, "note")).toBeNull();
    expect(cleanNote(null, "note")).toBeNull();
    expect(cleanNote("   ", "note")).toBeNull();
    expect(cleanNote("  hello  ", "note")).toBe("hello");
    expect(cleanNote("x".repeat(500), "note")).toHaveLength(500);
    expect(() => cleanNote("x".repeat(501), "note")).toThrow(InvalidInputError);
    expect(() => cleanNote(5, "note")).toThrow(InvalidInputError);
    expect(() => cleanNote("abcdef", "note", 5)).toThrow(InvalidInputError);
  });
});
