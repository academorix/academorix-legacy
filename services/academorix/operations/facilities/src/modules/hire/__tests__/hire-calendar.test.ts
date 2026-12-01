import { describe, expect, it } from "vitest";

import { calendarYear } from "../functions/hire-calendar.function";

describe("calendarYear: the year of a quote's number follows the academy's zone, not UTC", () => {
  it("Dubai (UTC+4): 31 Dec 19:59 UTC is still the old year, 20:00 UTC is the new one", () => {
    expect(calendarYear(new Date("2026-12-31T19:59:59.000Z"), "Asia/Dubai")).toBe(2026);
    expect(calendarYear(new Date("2026-12-31T20:00:00.000Z"), "Asia/Dubai")).toBe(2027);
  });

  it("a zone behind UTC keeps the old year after UTC's midnight (New York: 1 Jan 03:00 UTC is 31 Dec local)", () => {
    expect(calendarYear(new Date("2027-01-01T03:00:00.000Z"), "America/New_York")).toBe(2026);
    expect(calendarYear(new Date("2027-01-01T05:00:00.000Z"), "America/New_York")).toBe(2027);
  });

  it("UTC itself is UTC", () => {
    expect(calendarYear(new Date("2026-12-31T23:59:59.000Z"), "UTC")).toBe(2026);
    expect(calendarYear(new Date("2027-01-01T00:00:00.000Z"), "UTC")).toBe(2027);
  });
});
