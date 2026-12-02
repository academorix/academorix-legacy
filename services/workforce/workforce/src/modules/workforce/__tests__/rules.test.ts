import { describe, expect, it } from "vitest";

import {
  cleanNote,
  containsWindow,
  countDays,
  dateRangesOverlap,
  datesBetween,
  haversineMeters,
  minutesOfDay,
  NOTE_MAX,
  parseShiftWindow,
  SHIFT_MAX_HOURS,
  weekdayOf,
  windowsOverlap,
} from "../functions/rules.function";
import {
  type AvailabilityWindow,
  leaveRangeOfShift,
  segmentAvailable,
  shiftAvailable,
  shiftDaySegments,
  windowsForDate,
} from "../functions/rules-eligibility.function";

/*
 * ACA-1965, the shared workforce rules (rules.ts) and the availability rules every area leans on
 * (rules-eligibility.ts): pure, no I/O. The area rules have their own files (rules-clock,
 * rules-leave, rules-swaps, reach).
 */

const at = (iso: string) => new Date(iso);

describe("windowsOverlap", () => {
  it("half-open windows: sharing time overlaps, touching ends do not", () => {
    const a = { start: at("2026-12-01T09:00:00Z"), end: at("2026-12-01T11:00:00Z") };
    expect(
      windowsOverlap(a, { start: at("2026-12-01T10:00:00Z"), end: at("2026-12-01T12:00:00Z") }),
    ).toBe(true);
    expect(
      windowsOverlap(a, { start: at("2026-12-01T11:00:00Z"), end: at("2026-12-01T12:00:00Z") }),
    ).toBe(false);
    expect(
      windowsOverlap(a, { start: at("2026-12-01T09:30:00Z"), end: at("2026-12-01T10:00:00Z") }),
    ).toBe(true);
    expect(windowsOverlap({ start: 0, end: 10 }, { start: 10, end: 20 })).toBe(false);
  });
});

describe("haversineMeters", () => {
  it("is zero at the same point and about 111 km per degree of latitude", () => {
    const p = { lat: 25.2048, lng: 55.2708 };
    expect(haversineMeters(p, p)).toBe(0);
    expect(Math.round(haversineMeters(p, { lat: p.lat + 1, lng: p.lng }) / 1000)).toBe(111);
    expect(haversineMeters(p, { lat: p.lat + 150 / 111_195, lng: p.lng })).toBeCloseTo(150, 0);
  });
});

describe("minutesOfDay", () => {
  it("reads the minute in UTC by default and in the academy's zone when given", () => {
    expect(minutesOfDay(at("2026-12-01T00:00:00Z"))).toBe(0);
    expect(minutesOfDay(at("2026-12-01T23:59:00Z"))).toBe(1439);
    expect(minutesOfDay(at("2026-12-01T09:30:00Z"), "Asia/Dubai")).toBe(13 * 60 + 30);
    expect(minutesOfDay(at("2026-12-01T22:00:00Z"), "Asia/Dubai")).toBe(2 * 60);
  });
});

describe("containsWindow", () => {
  it("the inner window lies fully inside, ends may touch", () => {
    expect(containsWindow({ from: 540, to: 1020 }, { from: 540, to: 1020 })).toBe(true);
    expect(containsWindow({ from: 540, to: 1020 }, { from: 600, to: 660 })).toBe(true);
    expect(containsWindow({ from: 540, to: 1020 }, { from: 500, to: 600 })).toBe(false);
    expect(containsWindow({ from: 540, to: 1020 }, { from: 1000, to: 1030 })).toBe(false);
  });
});

describe("dates", () => {
  it("counts calendar days with both ends included and refuses a backwards range", () => {
    expect(countDays("2026-12-01", "2026-12-01")).toBe(1);
    expect(countDays("2026-12-30", "2027-01-02")).toBe(4);
    expect(countDays("2028-02-28", "2028-03-01")).toBe(3);
    expect(() => countDays("2026-12-02", "2026-12-01")).toThrow();
    expect(() => countDays("2026-13-01", "2026-12-01")).toThrow();
  });

  it("names the weekday, 0 for Sunday", () => {
    expect(weekdayOf("2026-11-29")).toBe(0);
    expect(weekdayOf("2026-12-05")).toBe(6);
  });

  it("inclusive date ranges overlap when they share one day", () => {
    expect(
      dateRangesOverlap(
        { from: "2026-12-01", to: "2026-12-03" },
        { from: "2026-12-03", to: "2026-12-05" },
      ),
    ).toBe(true);
    expect(
      dateRangesOverlap(
        { from: "2026-12-01", to: "2026-12-02" },
        { from: "2026-12-03", to: "2026-12-05" },
      ),
    ).toBe(false);
  });

  it("lists every date in a range, at most 366", () => {
    expect(datesBetween("2026-12-30", "2027-01-01")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(datesBetween("2028-01-01", "2028-12-31")).toHaveLength(366);
    expect(() => datesBetween("2026-01-01", "2027-01-02")).toThrow();
  });
});

describe("parseShiftWindow", () => {
  it("takes two ISO instants, the end after the start, at most a day apart", () => {
    const w = parseShiftWindow("2026-12-01T09:00:00Z", "2026-12-01T11:00:00Z");
    expect(w.endsAt.getTime() - w.startsAt.getTime()).toBe(2 * 3_600_000);
    expect(() => parseShiftWindow("2026-12-01T09:00:00Z", "2026-12-01T09:00:00Z")).toThrow();
    expect(() => parseShiftWindow("2026-12-01T09:00:00Z", "2026-12-01T08:00:00Z")).toThrow();
    expect(() =>
      parseShiftWindow(
        "2026-12-01T09:00:00Z",
        new Date(
          Date.parse("2026-12-01T09:00:00Z") + SHIFT_MAX_HOURS * 3_600_000 + 1,
        ).toISOString(),
      ),
    ).toThrow();
    expect(() => parseShiftWindow("tomorrow", "2026-12-01T11:00:00Z")).toThrow();
  });
});

describe("cleanNote", () => {
  it("trims, turns blank into null and refuses non-text or too long", () => {
    expect(cleanNote(undefined, "note")).toBeNull();
    expect(cleanNote(null, "note")).toBeNull();
    expect(cleanNote("   ", "note")).toBeNull();
    expect(cleanNote("  hello ", "note")).toBe("hello");
    expect(cleanNote("x".repeat(NOTE_MAX), "note")).toHaveLength(NOTE_MAX);
    expect(() => cleanNote("x".repeat(NOTE_MAX + 1), "note")).toThrow(/at most/);
    expect(() => cleanNote(5, "note")).toThrow(/text/);
    expect(() => cleanNote("abcdef", "role", 5)).toThrow();
  });
});

describe("availability (rules-eligibility)", () => {
  const weekly = (
    weekday: number,
    from: number,
    to: number,
    available = true,
  ): AvailabilityWindow => ({
    kind: "weekly",
    weekday,
    onDate: null,
    fromMinute: from,
    toMinute: to,
    available,
  });
  const dated = (
    onDate: string,
    from: number,
    to: number,
    available = true,
  ): AvailabilityWindow => ({
    kind: "date",
    weekday: null,
    onDate,
    fromMinute: from,
    toMinute: to,
    available,
  });

  it("splits a shift into its local days, the end rounded up to the minute", () => {
    // 22:00 to 02:00 Dubai time across midnight.
    expect(
      shiftDaySegments(at("2026-12-01T18:00:00Z"), at("2026-12-01T22:00:00Z"), "Asia/Dubai"),
    ).toEqual([
      { date: "2026-12-01", from: 1320, to: 1440 },
      { date: "2026-12-02", from: 0, to: 120 },
    ]);
    expect(
      leaveRangeOfShift(at("2026-12-01T18:00:00Z"), at("2026-12-01T22:00:00Z"), "Asia/Dubai"),
    ).toEqual({
      from: "2026-12-01",
      to: "2026-12-02",
    });
  });

  it("a date's own windows replace the weekly ones of its weekday", () => {
    const list = [weekly(2, 540, 1020), dated("2026-12-01", 600, 660)];
    expect(windowsForDate(list, "2026-12-01")).toEqual([list[1]]);
    expect(windowsForDate(list, "2026-12-08")).toEqual([list[0]]);
    expect(windowsForDate(list, "2026-12-09")).toEqual([]);
  });

  it("no window means available; an open window must cover the shift; a blocked one refuses", () => {
    const seg = { date: "2026-12-01", from: 600, to: 720 };
    expect(segmentAvailable([], seg)).toBe(true);
    expect(segmentAvailable([weekly(2, 540, 1020)], seg)).toBe(true);
    expect(segmentAvailable([weekly(2, 660, 1020)], seg)).toBe(false);
    // Two touching windows merge to cover it.
    expect(segmentAvailable([weekly(2, 540, 660), weekly(2, 660, 780)], seg)).toBe(true);
    expect(segmentAvailable([weekly(2, 540, 1020), weekly(2, 700, 710, false)], seg)).toBe(false);
  });

  it("a shift is available only when every local day is", () => {
    const start = at("2026-12-01T18:00:00Z");
    const end = at("2026-12-01T22:00:00Z");
    const tue = weekly(2, 1200, 1440);
    expect(shiftAvailable([tue], start, end, "Asia/Dubai")).toBe(true);
    expect(shiftAvailable([tue, weekly(3, 60, 1440)], start, end, "Asia/Dubai")).toBe(false);
    expect(shiftAvailable([tue, weekly(3, 0, 180)], start, end, "Asia/Dubai")).toBe(true);
  });
});
