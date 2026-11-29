import { describe, expect, it } from "vitest";

import {
  firstCycle,
  firstCycleWorking,
  prorateFirstCycle,
  weeklyAllowanceUnits,
} from "../billing-cycles";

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
  it("a cut week belongs to the cycle holding its Monday: renewals add up to the weekly number", () => {
    // '2 times a week', calendar months, renewals (not the opening cycle).
    // November 2026 starts on a Sunday: Sun 1 Nov sits in the week of Mon 26 Oct, which October
    // holds → 0 here. Mondays 2, 9, 16, 23, 30 Nov are November's: 5 weeks × 2 = 10 (the week of
    // Mon 30 Nov runs into December, and December gives it nothing).
    const nov = weeklyAllowanceUnits({ perWeek: 2, start: "2026-11-01", end: "2026-11-30" });
    expect(nov.weeks.map((w) => [w.from, w.to, w.units])).toEqual([
      ["2026-11-01", "2026-11-01", 0],
      ["2026-11-02", "2026-11-08", 2],
      ["2026-11-09", "2026-11-15", 2],
      ["2026-11-16", "2026-11-22", 2],
      ["2026-11-23", "2026-11-29", 2],
      ["2026-11-30", "2026-11-30", 2],
    ]);
    expect(nov.units).toBe(10);
    // October 2026 (Thu 1 Oct): the week of Mon 28 Sep is September's; Mondays 5, 12, 19, 26 → 8.
    const oct = weeklyAllowanceUnits({ perWeek: 2, start: "2026-10-01", end: "2026-10-31" });
    expect(oct.weeks.map((w) => w.units)).toEqual([0, 2, 2, 2, 2]);
    expect(oct.units).toBe(8);
    // December 2026 (Tue 1 Dec): the week of Mon 30 Nov is November's; Mondays 7, 14, 21, 28 → 8.
    const dec = weeklyAllowanceUnits({ perWeek: 2, start: "2026-12-01", end: "2026-12-31" });
    expect(dec.weeks.map((w) => w.units)).toEqual([0, 2, 2, 2, 2]);
    expect(dec.units).toBe(8);
    // Across the boundaries every week is granted once: 28 Sep → 3 Jan is 14 weeks less the
    // September week = 13 weeks; Oct + Nov + Dec = 26 = 13 × 2. (The old rounding gave each cut
    // week to both sides: October 10, November 10, December 10 = 30.)
    expect(oct.units + nov.units + dec.units).toBe(26);
  });

  it("with allowed days, a cut week splits by the allowed days in each cycle, adding up to the weekly number", () => {
    // Trains Mon (1) and Wed (3), twice a week. The week of Mon 30 Nov: November holds Mon 30 → 1;
    // December holds Wed 2 Dec → what November left (2 − 1) → 1. Together 2.
    const nov = weeklyAllowanceUnits({
      perWeek: 2,
      start: "2026-11-01",
      end: "2026-11-30",
      allowedDays: [1, 3],
    });
    const dec = weeklyAllowanceUnits({
      perWeek: 2,
      start: "2026-12-01",
      end: "2026-12-31",
      allowedDays: [1, 3],
    });
    expect(nov.weeks.map((w) => w.units)).toEqual([0, 2, 2, 2, 2, 1]);
    expect(dec.weeks.map((w) => w.units)).toEqual([1, 2, 2, 2, 2]);
    expect(nov.weeks.at(-1)!.units + dec.weeks[0]!.units).toBe(2);
    // Mon, Wed and Fri allowed but twice a week: the week of Mon 30 Nov gives November 1 (Mon) and
    // December at most 1 more (Wed and Fri are inside, the weekly number caps the pair at 2).
    const decMwf = weeklyAllowanceUnits({
      perWeek: 2,
      start: "2026-12-01",
      end: "2026-12-06",
      allowedDays: [1, 3, 5],
    });
    expect(decMwf.units).toBe(1);
  });

  it("the opening cycle counts its cut first week (no cycle before holds that Monday)", () => {
    // Starts Wed 18 Nov, trains Mon and Wed: that week has Wed only → 1; Mon 23 → 2; the week of
    // Mon 30 Nov is November's, Mon 30 is inside → 1.
    const r = weeklyAllowanceUnits({
      perWeek: 2,
      start: "2026-11-18",
      end: "2026-11-30",
      allowedDays: [1, 3],
      opening: true,
    });
    expect(r.weeks.map((w) => w.units)).toEqual([1, 2, 1]);
    expect(r.units).toBe(4);
    // Without allowed days: Wed 18 → Sun 22 is 5 of 7 days of 2 → 1.43, rounded up → 2; then 2; then
    // the week of Mon 30 Nov is November's → 2.
    expect(
      weeklyAllowanceUnits({
        perWeek: 2,
        start: "2026-11-18",
        end: "2026-11-30",
        opening: true,
      }).weeks.map((w) => w.units),
    ).toEqual([2, 2, 2]);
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
