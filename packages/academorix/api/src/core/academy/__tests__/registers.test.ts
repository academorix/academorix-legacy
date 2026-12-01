import { describe, expect, it } from "vitest";

import { zoneDay, zoneDayStart } from "../registers";

/*
 * Attendance › Registers lists a session of "today" even before it starts, and its window ends
 * "today". Both are the academy's calendar days: a UTC day turns four hours before a Dubai one.
 */

const DUBAI = "Asia/Dubai";

describe("zoneDay", () => {
  it("is the academy's date, not UTC's, late in the evening", () => {
    // 22:30 UTC on 24 Nov is 02:30 on 25 Nov in Dubai.
    expect(zoneDay(Date.parse("2026-11-24T22:30:00Z"), DUBAI)).toBe("2026-11-25");
    expect(zoneDay(Date.parse("2026-11-24T22:30:00Z"), "UTC")).toBe("2026-11-24");
  });

  it("agrees with UTC while the two dates are the same", () => {
    expect(zoneDay(Date.parse("2026-11-24T14:00:00Z"), DUBAI)).toBe("2026-11-24");
    // 19:59 UTC is the last minute of the Dubai 24th; 20:00 UTC starts the 25th.
    expect(zoneDay(Date.parse("2026-11-24T19:59:59Z"), DUBAI)).toBe("2026-11-24");
    expect(zoneDay(Date.parse("2026-11-24T20:00:00Z"), DUBAI)).toBe("2026-11-25");
  });
});

describe("zoneDayStart", () => {
  it("is the instant the academy's day begins", () => {
    expect(new Date(zoneDayStart("2026-11-25", DUBAI)).toISOString()).toBe(
      "2026-11-24T20:00:00.000Z",
    );
    expect(new Date(zoneDayStart("2026-11-25", "UTC")).toISOString()).toBe(
      "2026-11-25T00:00:00.000Z",
    );
  });

  it("follows a daylight-saving zone on both sides of the change", () => {
    // New York: daylight time (UTC-4) until 1 Nov 2026 at 02:00, standard time (UTC-5) after.
    expect(new Date(zoneDayStart("2026-11-01", "America/New_York")).toISOString()).toBe(
      "2026-11-01T04:00:00.000Z",
    );
    expect(new Date(zoneDayStart("2026-11-02", "America/New_York")).toISOString()).toBe(
      "2026-11-02T05:00:00.000Z",
    );
  });

  it("a session that starts in the evening UTC is inside today's window for Dubai", () => {
    const now = Date.parse("2026-11-24T22:30:00Z"); // the 25th in Dubai
    const today = zoneDay(now, DUBAI);
    const endOfToday = zoneDayStart("2026-11-26", DUBAI) - 1;
    const sessionAt = Date.parse("2026-11-25T13:00:00Z"); // 17:00 Dubai, later the same day
    expect(zoneDay(sessionAt, DUBAI)).toBe(today);
    expect(sessionAt).toBeLessThanOrEqual(endOfToday);
  });
});
