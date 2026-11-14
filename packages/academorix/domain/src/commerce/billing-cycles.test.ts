import { describe, expect, it } from "vitest";

import {
  firstCycle,
  firstCycleWorking,
  prorateFirstCycle,
  weeklyAllowanceUnits,
} from "./billing-cycles";

describe("D1: calendar-month cycles with a prorated first cycle", () => {
  it("a membership starting on the 13th pays the rest of the month, then renews on the 1st", () => {
    const c = firstCycle("2026-11-13", 1, "calendar_month");
    expect(c).toEqual({
      periodStart: "2026-11-13",
      periodEnd: "2026-11-30",
      nextBillOn: "2026-12-01",
      cycleStart: "2026-11-01",
      days: 18,
      ofDays: 30,
      prorated: true,
    });
    // 8 sessions, AED 450.00: 18/30 → AED 270.00 and 4.8 → 5 sessions (rounded up).
    expect(
      prorateFirstCycle({ priceMinor: 45_000, sessionsPerCycle: 8, days: 18, ofDays: 30 }),
    ).toEqual({ priceMinor: 27_000, sessions: 5 });
    expect(firstCycleWorking({ days: 18, ofDays: 30, sessions: 5, ofSessions: 8 })).toBe(
      "18 of 30 days: 5 of 8 sessions",
    );
  });

  it("starting on the 1st, or anchored on the start date, is a full cycle", () => {
    expect(firstCycle("2026-12-01", 1, "calendar_month").prorated).toBe(false);
    const rolling = firstCycle("2026-11-13", 1, "subscription_start");
    expect(rolling).toMatchObject({
      periodEnd: "2026-12-12",
      nextBillOn: "2026-12-13",
      prorated: false,
    });
    expect(
      prorateFirstCycle({ priceMinor: 45_000, sessionsPerCycle: 8, days: 31, ofDays: 31 }),
    ).toEqual({ priceMinor: 45_000, sessions: 8 });
  });

  it("a termly cadence anchors on the 1st of the start month; February and leap years count days", () => {
    expect(firstCycle("2027-01-20", 3, "calendar_month")).toMatchObject({
      periodEnd: "2027-03-31",
      nextBillOn: "2027-04-01",
      days: 71,
      ofDays: 90,
    });
    expect(firstCycle("2028-02-15", 1, "calendar_month")).toMatchObject({ days: 15, ofDays: 29 });
  });

  it("price rounds half-up, sessions never round down below what the days earned", () => {
    expect(
      prorateFirstCycle({ priceMinor: 10_000, sessionsPerCycle: 13, days: 1, ofDays: 31 }),
    ).toEqual({ priceMinor: 323, sessions: 1 });
  });
});

describe("weekly-frequency allowances", () => {
  it("whole weeks give the full number; weeks cut by the cycle give their share", () => {
    // November 2026: Sun 1st (a cut week of 1 day), four whole weeks Mon 2nd – Sun 29th, Mon 30th.
    const r = weeklyAllowanceUnits({ perWeek: 2, start: "2026-11-01", end: "2026-11-30" });
    expect(r.weeks.map((w) => [w.from, w.to, w.units])).toEqual([
      ["2026-11-01", "2026-11-01", 1],
      ["2026-11-02", "2026-11-08", 2],
      ["2026-11-09", "2026-11-15", 2],
      ["2026-11-16", "2026-11-22", 2],
      ["2026-11-23", "2026-11-29", 2],
      ["2026-11-30", "2026-11-30", 1],
    ]);
    expect(r.units).toBe(10);
  });

  it("with allowed days, a cut week gives the allowed days inside the cycle, at most the weekly number", () => {
    // Trains Mon (1) and Wed (3). Cycle from Wed 18 Nov: that week has Wed only → 1.
    const r = weeklyAllowanceUnits({
      perWeek: 2,
      start: "2026-11-18",
      end: "2026-11-30",
      allowedDays: [1, 3],
    });
    expect(r.weeks.map((w) => w.units)).toEqual([1, 2, 1]);
    expect(r.units).toBe(4);
  });

  it("nothing to grant for a zero rate or an empty cycle", () => {
    expect(weeklyAllowanceUnits({ perWeek: 0, start: "2026-11-01", end: "2026-11-30" }).units).toBe(
      0,
    );
    expect(weeklyAllowanceUnits({ perWeek: 2, start: "2026-11-30", end: "2026-11-01" }).units).toBe(
      0,
    );
  });
});
