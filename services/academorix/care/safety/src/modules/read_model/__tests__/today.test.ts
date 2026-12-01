/**
 * Figentra file contract:
 * Purpose: pins how the safety tracker decides which sessions are "today" (the academy's local day).
 * Scope: services/academorix/care/safety.
 * Owner: test-engineer
 * Secrets: forbidden
 */
import { describe, expect, it } from "vitest";
import { localDate } from "../services/core.service";
import { startsLocalToday } from "../functions/views.function";

describe("today's sessions follow the academy's local day", () => {
  // 23:50 UTC on 16 Oct is 03:50 on 17 Oct in Dubai.
  const now = new Date("2026-10-16T23:50:00Z");

  it("localDate reads the calendar date in the zone, UTC when the zone is missing or unknown", () => {
    expect(localDate(now, "Asia/Dubai")).toBe("2026-10-17");
    expect(localDate(now, null)).toBe("2026-10-16");
    expect(localDate(now, "Not/AZone")).toBe("2026-10-16");
  });

  it("a session just after UTC midnight is still today in Dubai", () => {
    expect(startsLocalToday("2026-10-17T00:10:00Z", "Asia/Dubai", now)).toBe(true);
  });

  it("yesterday evening in Dubai is not today, even though it is the same UTC date", () => {
    expect(startsLocalToday("2026-10-16T19:00:00Z", "Asia/Dubai", now)).toBe(false);
  });

  it("zones behind UTC keep their own day", () => {
    // 23:50 UTC is 19:50 on 16 Oct in New York.
    expect(startsLocalToday("2026-10-16T22:00:00Z", "America/New_York", now)).toBe(true);
    expect(startsLocalToday("2026-10-17T05:00:00Z", "America/New_York", now)).toBe(false);
  });
});
