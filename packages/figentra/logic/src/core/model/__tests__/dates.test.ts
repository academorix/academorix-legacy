import { describe, expect, it } from "vitest";

import {
  addDays,
  daysBetween,
  hhmmToMinutes,
  localIsoDate,
  minutesToHhmm,
  pad2,
  todayIn,
} from "../dates";

describe("pad2", () => {
  it("pads to two digits", () => {
    expect(pad2(5)).toBe("05");
    expect(pad2(12)).toBe("12");
    expect(pad2(0)).toBe("00");
  });
});

describe("localIsoDate", () => {
  it("is the device's calendar day, padded", () => {
    expect(localIsoDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localIsoDate(new Date(2026, 10, 17, 0, 1))).toBe("2026-11-17");
    expect(localIsoDate(new Date(2026, 11, 31, 12))).toBe("2026-12-31");
  });
});

describe("todayIn", () => {
  it("is the academy's day, not the UTC day", () => {
    const lateEveningInUtc = new Date("2026-11-17T21:30:00Z");
    expect(todayIn("UTC", lateEveningInUtc)).toBe("2026-11-17");
    expect(todayIn("Asia/Dubai", lateEveningInUtc)).toBe("2026-11-18");
    expect(todayIn("America/New_York", lateEveningInUtc)).toBe("2026-11-17");
  });

  it("follows the zone across the early hours too", () => {
    const earlyInUtc = new Date("2026-11-17T01:00:00Z");
    expect(todayIn("America/Los_Angeles", earlyInUtc)).toBe("2026-11-16");
    expect(todayIn("Asia/Dubai", earlyInUtc)).toBe("2026-11-17");
  });

  it("defaults to now", () => {
    expect(todayIn("UTC")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("re-exported day maths", () => {
  it("counts whole days and adds days across a month end", () => {
    expect(daysBetween("2026-11-17", "2026-12-01")).toBe(14);
    expect(daysBetween("2026-12-01", "2026-11-17")).toBe(-14);
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("hhmmToMinutes / minutesToHhmm", () => {
  it("converts both ways", () => {
    expect(hhmmToMinutes("00:00")).toBe(0);
    expect(hhmmToMinutes("17:30")).toBe(1050);
    expect(hhmmToMinutes("23:59")).toBe(1439);
    expect(minutesToHhmm(0)).toBe("00:00");
    expect(minutesToHhmm(1050)).toBe("17:30");
    expect(minutesToHhmm(1439)).toBe("23:59");
  });

  it("refuses what is not a 24-hour clock time", () => {
    for (const bad of ["", "24:00", "7:30", "17:60", "17:3", "17:30:00", "ab:cd"]) {
      expect(hhmmToMinutes(bad)).toBeNull();
    }
    for (const bad of [-1, 1440, 1.5, Number.NaN]) expect(minutesToHhmm(bad)).toBeNull();
  });

  it("round-trips every minute of the day", () => {
    for (let m = 0; m < 1440; m++) expect(hhmmToMinutes(minutesToHhmm(m)!)).toBe(m);
  });
});
