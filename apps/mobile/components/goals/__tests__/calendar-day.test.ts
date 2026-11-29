import { describe, expect, it } from "vitest";

import { toCalendarDay } from "../calendar-day";

describe("toCalendarDay", () => {
  it("round-trips a YYYY-MM-DD", () => {
    expect(toCalendarDay("2026-10-23")?.toString()).toBe("2026-10-23");
  });
  it("keeps the calendar day of a date-time, never shifting it by time zone", () => {
    expect(toCalendarDay("2026-01-01T23:30:00.000Z")?.toString()).toBe("2026-01-01");
  });
  it("returns undefined for empty or malformed input", () => {
    expect(toCalendarDay(undefined)).toBeUndefined();
    expect(toCalendarDay("")).toBeUndefined();
    expect(toCalendarDay("23/10/2026")).toBeUndefined();
  });
  it("rejects impossible days instead of moving them", () => {
    expect(toCalendarDay("2026-02-30")).toBeUndefined();
    expect(toCalendarDay("2026-13-01")).toBeUndefined();
  });
});
