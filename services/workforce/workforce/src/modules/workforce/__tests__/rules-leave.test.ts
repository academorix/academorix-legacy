import { describe, expect, it } from "vitest";

import {
  assertNotice,
  assertWithinBalance,
  daysUntil,
  LeaveRuleError,
  overlapsLive,
  parseAvailability,
  parseBalance,
  parseLeaveRequest,
  remainingDays,
  splitDaysByYear,
  usedDays,
  yearsOf,
  type LeaveSpan,
} from "../functions/rules-leave.function";

/* W4 pure rules: stored-window validation, leave fields, notice, year split and balance maths. */

const refusal = (fn: () => unknown): string => {
  try {
    fn();
    return "ok";
  } catch (e) {
    if (e instanceof LeaveRuleError) return e.code;
    throw e;
  }
};

const thrown = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
};

const weekly = (weekday: number, fromMinute: number, toMinute: number, available = true) => ({
  kind: "weekly" as const,
  weekday,
  fromMinute,
  toMinute,
  available,
});

const span = (
  fromDate: string,
  toDate: string,
  days: number,
  state: LeaveSpan["state"] = "approved",
  kind: LeaveSpan["kind"] = "annual",
  id?: string,
): LeaveSpan => ({ id, kind, state, fromDate, toDate, days });

describe("parseAvailability", () => {
  it("accepts weekly and date windows and trims the note", () => {
    const out = parseAvailability([
      { ...weekly(1, 540, 1020), note: "  school run at 3  " },
      { kind: "date", onDate: "2026-12-02", fromMinute: 0, toMinute: 1440, available: false },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      kind: "weekly",
      weekday: 1,
      onDate: null,
      note: "school run at 3",
    });
    expect(out[1]).toMatchObject({ kind: "date", weekday: null, onDate: "2026-12-02", note: null });
  });

  it("accepts an empty list (it clears the windows)", () => {
    expect(parseAvailability([])).toEqual([]);
  });

  it("refuses a list that is not a list and more than 40 windows", () => {
    expect(refusal(() => parseAvailability(null))).toBe("workforce_availability_invalid");
    expect(refusal(() => parseAvailability({}))).toBe("workforce_availability_invalid");
    const forty = Array.from({ length: 40 }, (_, i) => weekly(i % 7, i * 10, i * 10 + 5));
    expect(parseAvailability(forty.slice(0, 7))).toHaveLength(7);
    // 41 distinct windows: the count is refused before any overlap is looked at.
    expect(refusal(() => parseAvailability([...forty, weekly(0, 900, 910)]))).toBe(
      "workforce_availability_invalid",
    );
  });

  it("refuses a weekly window without a weekday, or with a date", () => {
    expect(
      refusal(() =>
        parseAvailability([{ kind: "weekly", fromMinute: 0, toMinute: 60, available: true }]),
      ),
    ).toBe("workforce_availability_invalid");
    expect(refusal(() => parseAvailability([weekly(7, 0, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([weekly(-1, 0, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([{ ...weekly(1, 0, 60), onDate: "2026-12-01" }]))).toBe(
      "workforce_availability_invalid",
    );
  });

  it("refuses a date window without a real date, or with a weekday", () => {
    const base = { kind: "date", fromMinute: 0, toMinute: 60, available: true };
    expect(refusal(() => parseAvailability([base]))).toBe("workforce_availability_invalid");
    expect(refusal(() => parseAvailability([{ ...base, onDate: "2026-02-30" }]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([{ ...base, onDate: "2026-12-01", weekday: 2 }]))).toBe(
      "workforce_availability_invalid",
    );
  });

  it("refuses minutes out of range, not whole, or not from < to", () => {
    expect(refusal(() => parseAvailability([weekly(1, 60, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([weekly(1, 120, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([weekly(1, -1, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([weekly(1, 0, 1441)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([weekly(1, 0.5, 60)]))).toBe(
      "workforce_availability_invalid",
    );
    expect(parseAvailability([weekly(1, 0, 1440)])).toHaveLength(1);
  });

  it("refuses a non-boolean available flag and a note over 500 characters", () => {
    expect(refusal(() => parseAvailability([{ ...weekly(1, 0, 60), available: "yes" }]))).toBe(
      "workforce_availability_invalid",
    );
    expect(refusal(() => parseAvailability([{ ...weekly(1, 0, 60), note: "x".repeat(501) }]))).toBe(
      "workforce_availability_invalid",
    );
  });

  it("refuses two overlapping windows of the same day and flag; touching or other flags are fine", () => {
    expect(refusal(() => parseAvailability([weekly(1, 540, 720), weekly(1, 700, 900)]))).toBe(
      "workforce_availability_overlap",
    );
    // The same window twice overlaps itself.
    expect(refusal(() => parseAvailability([weekly(2, 0, 60), weekly(2, 0, 60)]))).toBe(
      "workforce_availability_overlap",
    );
    expect(parseAvailability([weekly(1, 540, 720), weekly(1, 720, 900)])).toHaveLength(2);
    expect(parseAvailability([weekly(1, 540, 720), weekly(1, 600, 660, false)])).toHaveLength(2);
    expect(parseAvailability([weekly(1, 540, 720), weekly(2, 540, 720)])).toHaveLength(2);
    expect(
      refusal(() =>
        parseAvailability([
          { kind: "date", onDate: "2026-12-02", fromMinute: 0, toMinute: 600, available: true },
          { kind: "date", onDate: "2026-12-02", fromMinute: 500, toMinute: 700, available: true },
        ]),
      ),
    ).toBe("workforce_availability_overlap");
  });
});

describe("parseLeaveRequest", () => {
  const ok = { kind: "annual", fromDate: "2026-12-01", toDate: "2026-12-05", days: 3 };

  it("accepts a request, with the note trimmed or absent", () => {
    expect(parseLeaveRequest({ ...ok, note: " flu " })).toEqual({ ...ok, note: "flu" });
    expect(parseLeaveRequest(ok).note).toBeNull();
  });

  it("allows days from 1 up to the inclusive calendar span", () => {
    expect(parseLeaveRequest({ ...ok, days: 1 }).days).toBe(1);
    expect(parseLeaveRequest({ ...ok, days: 5 }).days).toBe(5);
    expect(refusal(() => parseLeaveRequest({ ...ok, days: 6 }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(refusal(() => parseLeaveRequest({ ...ok, days: 0 }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(refusal(() => parseLeaveRequest({ ...ok, days: 2.5 }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(refusal(() => parseLeaveRequest({ ...ok, days: "3" }))).toBe(
      "workforce_leave_dates_invalid",
    );
  });

  it("refuses an end before the start and dates that are not dates", () => {
    expect(refusal(() => parseLeaveRequest({ ...ok, toDate: "2026-11-30" }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(refusal(() => parseLeaveRequest({ ...ok, fromDate: "tomorrow" }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(refusal(() => parseLeaveRequest({ ...ok, toDate: "2026-02-30" }))).toBe(
      "workforce_leave_dates_invalid",
    );
    expect(parseLeaveRequest({ ...ok, toDate: "2026-12-01", days: 1 }).toDate).toBe("2026-12-01");
  });

  it("refuses a range longer than 366 days", () => {
    expect(
      refusal(() =>
        parseLeaveRequest({ ...ok, fromDate: "2026-01-01", toDate: "2027-01-02", days: 10 }),
      ),
    ).toBe("workforce_leave_dates_invalid");
    expect(
      parseLeaveRequest({ ...ok, fromDate: "2026-01-01", toDate: "2026-12-31", days: 10 }).days,
    ).toBe(10);
  });

  it("refuses an unknown kind, a missing body and a note over 500 characters", () => {
    expect(refusal(() => parseLeaveRequest({ ...ok, kind: "holiday" }))).toBe(
      "workforce_invalid_argument",
    );
    expect(refusal(() => parseLeaveRequest(null))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseLeaveRequest({ ...ok, note: "x".repeat(501) }))).toBe(
      "workforce_invalid_argument",
    );
    for (const kind of ["annual", "sick", "unpaid", "other"])
      expect(parseLeaveRequest({ ...ok, kind }).kind).toBe(kind);
  });
});

describe("parseBalance", () => {
  it("accepts a year, a kind and whole days from 0 to 366", () => {
    expect(parseBalance(2026, "annual", 30)).toEqual({
      year: 2026,
      kind: "annual",
      entitledDays: 30,
    });
    expect(parseBalance(2026, "sick", 0).entitledDays).toBe(0);
    expect(parseBalance(2026, "other", 366).entitledDays).toBe(366);
  });

  it("refuses anything else", () => {
    expect(refusal(() => parseBalance(1999, "annual", 30))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026.5, "annual", 30))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026, "holiday", 30))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026, "annual", -1))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026, "annual", 367))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026, "annual", 1.5))).toBe("workforce_invalid_argument");
    expect(refusal(() => parseBalance(2026, "annual", "30"))).toBe("workforce_invalid_argument");
  });
});

describe("notice days", () => {
  it("counts whole calendar days from today to the first day", () => {
    expect(daysUntil("2026-11-19", "2026-11-19")).toBe(0);
    expect(daysUntil("2026-11-19", "2026-11-26")).toBe(7);
    expect(daysUntil("2026-11-19", "2026-11-18")).toBe(-1);
    expect(daysUntil("2026-12-30", "2027-01-02")).toBe(3);
  });

  it("holds annual leave to the notice and no other kind", () => {
    expect(refusal(() => assertNotice("annual", "2026-11-25", "2026-11-19", 7))).toBe(
      "workforce_leave_notice_too_short",
    );
    expect(refusal(() => assertNotice("annual", "2026-11-26", "2026-11-19", 7))).toBe("ok");
    expect(refusal(() => assertNotice("annual", "2026-11-27", "2026-11-19", 7))).toBe("ok");
    for (const kind of ["sick", "unpaid", "other"] as const)
      expect(refusal(() => assertNotice(kind, "2026-11-19", "2026-11-19", 7))).toBe("ok");
  });

  it("with no notice rule (0) even a start in the past is allowed", () => {
    expect(refusal(() => assertNotice("annual", "2026-11-01", "2026-11-19", 0))).toBe("ok");
    expect(refusal(() => assertNotice("annual", "2026-11-01", "2026-11-19", 1))).toBe(
      "workforce_leave_notice_too_short",
    );
  });

  it("the refusal is a precondition", () => {
    const e = thrown(() => assertNotice("annual", "2026-11-19", "2026-11-19", 3));
    expect(e).toBeInstanceOf(LeaveRuleError);
    expect((e as LeaveRuleError).kind).toBe("precondition");
  });
});

describe("years and the split of days", () => {
  it("lists the years a range touches", () => {
    expect(yearsOf("2026-03-01", "2026-03-09")).toEqual([2026]);
    expect(yearsOf("2026-12-30", "2027-01-02")).toEqual([2026, 2027]);
    expect(yearsOf("2026-12-31", "2028-01-01")).toEqual([2026, 2027, 2028]);
  });

  it("keeps a one-year request whole", () => {
    expect([...splitDaysByYear("2026-03-01", "2026-03-09", 6)]).toEqual([[2026, 6]]);
  });

  it("splits a two-year request in proportion to the calendar days, adding up to the stated days", () => {
    // 30 Dec to 2 Jan: two days in 2026, two in 2027.
    expect([...splitDaysByYear("2026-12-30", "2027-01-02", 4)]).toEqual([
      [2026, 2],
      [2027, 2],
    ]);
    // 29 Dec to 2 Jan: three calendar days in 2026, two in 2027; 5 working days -> 3 and 2.
    expect([...splitDaysByYear("2026-12-29", "2027-01-02", 5)]).toEqual([
      [2026, 3],
      [2027, 2],
    ]);
    for (const days of [1, 2, 3, 4, 5]) {
      const parts = [...splitDaysByYear("2026-12-29", "2027-01-02", days).values()];
      expect(parts.reduce((a, b) => a + b, 0)).toBe(days);
    }
  });

  it("splits across three years", () => {
    const parts = splitDaysByYear("2026-12-31", "2028-01-01", 10);
    expect([...parts.keys()]).toEqual([2026, 2027, 2028]);
    expect([...parts.values()].reduce((a, b) => a + b, 0)).toBe(10);
    expect(parts.get(2027)).toBeGreaterThan(8);
  });
});

describe("balance maths", () => {
  const requests: LeaveSpan[] = [
    span("2026-03-01", "2026-03-05", 5, "approved", "annual", "a"),
    span("2026-04-01", "2026-04-02", 2, "requested", "annual", "b"),
    span("2026-05-01", "2026-05-03", 3, "declined", "annual", "c"),
    span("2026-06-01", "2026-06-04", 4, "cancelled", "annual", "d"),
    span("2026-07-01", "2026-07-02", 2, "approved", "sick", "e"),
    span("2026-12-29", "2027-01-02", 5, "approved", "annual", "f"),
  ];

  it("counts only approved requests of the year and kind", () => {
    expect(usedDays(requests, 2026, "annual")).toBe(5 + 3);
    expect(usedDays(requests, 2027, "annual")).toBe(2);
    expect(usedDays(requests, 2026, "sick")).toBe(2);
    expect(usedDays(requests, 2026, "unpaid")).toBe(0);
    expect(usedDays(requests, 2025, "annual")).toBe(0);
  });

  it("leaves out the request being decided", () => {
    expect(usedDays(requests, 2026, "annual", "f")).toBe(5);
    expect(usedDays(requests, 2026, "annual", "a")).toBe(3);
  });

  it("remaining is entitled minus used and may go negative", () => {
    expect(remainingDays(30, 8)).toBe(22);
    expect(remainingDays(5, 8)).toBe(-3);
  });

  it("allows up to the entitlement and refuses past it", () => {
    expect(refusal(() => assertWithinBalance(2026, 30, 25, 5))).toBe("ok");
    expect(refusal(() => assertWithinBalance(2026, 30, 25, 6))).toBe(
      "workforce_leave_balance_exceeded",
    );
    expect(refusal(() => assertWithinBalance(2026, 0, 0, 1))).toBe(
      "workforce_leave_balance_exceeded",
    );
    // Adding no days to a year is never refused, even if that year is already overdrawn.
    expect(refusal(() => assertWithinBalance(2026, 5, 8, 0))).toBe("ok");
    expect(refusal(() => assertWithinBalance(2026, 5, 8, 1))).toBe(
      "workforce_leave_balance_exceeded",
    );
    const e = thrown(() => assertWithinBalance(2026, 30, 28, 5)) as LeaveRuleError;
    expect(e.kind).toBe("precondition");
    expect(e.message).toContain("2 annual leave days left for 2026");
  });
});

describe("overlap with live requests", () => {
  const list: LeaveSpan[] = [
    span("2026-12-10", "2026-12-12", 3, "requested", "annual", "r"),
    span("2026-12-20", "2026-12-22", 3, "approved", "sick", "p"),
    span("2026-12-15", "2026-12-16", 2, "declined", "annual", "d"),
    span("2026-12-17", "2026-12-18", 2, "cancelled", "annual", "c"),
  ];

  it("a requested or approved request sharing any day overlaps", () => {
    expect(overlapsLive(list, "2026-12-12", "2026-12-14")).toBe(true);
    expect(overlapsLive(list, "2026-12-08", "2026-12-10")).toBe(true);
    expect(overlapsLive(list, "2026-12-21", "2026-12-21")).toBe(true);
    expect(overlapsLive(list, "2026-12-11", "2026-12-11")).toBe(true);
  });

  it("adjacent days, declined and cancelled requests do not", () => {
    expect(overlapsLive(list, "2026-12-13", "2026-12-14")).toBe(false);
    expect(overlapsLive(list, "2026-12-15", "2026-12-19")).toBe(false);
    expect(overlapsLive(list, "2026-12-23", "2026-12-24")).toBe(false);
  });

  it("ignores the request itself", () => {
    expect(overlapsLive(list, "2026-12-10", "2026-12-12", "r")).toBe(false);
  });
});
