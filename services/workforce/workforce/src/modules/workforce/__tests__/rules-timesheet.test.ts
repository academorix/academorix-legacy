import { describe, expect, it } from "vitest";

import type { WorkforceDutyWire } from "../../../../../../platform/service-kit/contracts/workforce";
import {
  buildTimesheets,
  checkMargin,
  checkRange,
  dutiesAt,
  isClockedIn,
  OPEN_GRACE_MS,
  pairEntries,
  readWindow,
  TIMESHEET_MAX_DAYS,
  type SheetEvent,
  type SheetShift,
} from "../functions/rules-timesheet";

/*
 * ACA-1339, the workforce contract's timesheet and on-duty rules (rules-timesheet.ts): pure, no I/O.
 * Written with the slice; run by the batch box-green.
 */

const at = (iso: string) => new Date(iso);
const TZ = "Asia/Dubai"; // UTC+4, no daylight saving

let n = 0;
const ev = (kind: "in" | "out", iso: string, more: Partial<SheetEvent> = {}): SheetEvent => ({
  id: `wck_${String(++n).padStart(4, "0")}`,
  staffId: "usr_a",
  shiftId: "wsh_1",
  kind,
  method: "own_phone",
  at: at(iso),
  atVenue: true,
  flags: [],
  ...more,
});

const shift = (
  id: string,
  start: string,
  end: string,
  more: Partial<SheetShift> = {},
): SheetShift => ({
  id,
  startsAt: at(start),
  endsAt: at(end),
  offSite: false,
  remoteAllowed: false,
  ...more,
});

const shifts = new Map<string, SheetShift>([
  ["wsh_1", shift("wsh_1", "2026-12-01T05:00:00Z", "2026-12-01T09:00:00Z")],
  ["wsh_2", shift("wsh_2", "2026-12-02T05:00:00Z", "2026-12-02T09:00:00Z")],
]);
const later = at("2026-12-10T00:00:00Z");

describe("checkRange", () => {
  it("accepts an inclusive range up to the limit and refuses the rest", () => {
    expect(checkRange("2026-12-01", "2026-12-31")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(() => checkRange("2026-12-02", "2026-12-01")).toThrow();
    expect(() => checkRange("2026-01-01", "2026-12-31")).toThrow(String(TIMESHEET_MAX_DAYS));
    expect(() => checkRange("yesterday", "2026-12-01")).toThrow();
  });
});

describe("readWindow", () => {
  it("reads two days either side of the local dates", () => {
    const w = readWindow("2026-12-01", "2026-12-01");
    expect(w.start.toISOString()).toBe("2026-11-29T00:00:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-04T00:00:00.000Z");
  });
});

describe("pairEntries", () => {
  it("pairs an in with the next out, in whole minutes, on the local date of the in", () => {
    const e = pairEntries(
      [ev("out", "2026-12-01T09:00:30Z"), ev("in", "2026-12-01T04:58:00Z")],
      shifts,
      TZ,
      later,
    );
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({
      date: "2026-12-01",
      shiftId: "wsh_1",
      workedMinutes: 242,
      scheduledMinutes: 240,
      flags: ["overtime"],
    });
  });

  it("an in late in the UTC evening falls on the next local date", () => {
    const e = pairEntries(
      [
        ev("in", "2026-12-01T21:00:00Z", { shiftId: null }),
        ev("out", "2026-12-01T23:00:00Z", { shiftId: null }),
      ],
      shifts,
      TZ,
      later,
    );
    expect(e[0]).toMatchObject({
      date: "2026-12-02",
      shiftId: null,
      workedMinutes: 120,
      scheduledMinutes: null,
    });
    expect(e[0]!.flags).toContain("no_shift");
  });

  it("a second in closes the first as missing_out; an out with nothing open is missing_in", () => {
    const e = pairEntries(
      [
        ev("in", "2026-12-01T05:00:00Z"),
        ev("in", "2026-12-01T06:00:00Z"),
        ev("out", "2026-12-01T09:00:00Z"),
        ev("out", "2026-12-01T09:05:00Z"),
      ],
      shifts,
      TZ,
      later,
    );
    expect(e.map((x) => [x.workedMinutes, x.flags])).toEqual([
      [0, ["missing_out"]],
      [180, []],
      [0, ["missing_in"]],
    ]);
    expect(e[2]).toMatchObject({ inAt: null, inEventId: null });
  });

  it("an unclosed in is in_progress until its shift ends plus the grace, then missing_out", () => {
    const open = [ev("in", "2026-12-01T05:00:00Z")];
    const during = new Date(at("2026-12-01T09:00:00Z").getTime() + OPEN_GRACE_MS - 1);
    expect(pairEntries(open, shifts, TZ, during)[0]!.flags).toEqual(["in_progress"]);
    expect(pairEntries(open, shifts, TZ, later)[0]!.flags).toEqual(["missing_out"]);
  });

  it("carries the events' own words and marks manual and not-at-venue events", () => {
    const e = pairEntries(
      [
        ev("in", "2026-12-01T05:10:00Z", {
          flags: ["late", "offline", "weak_location"],
          atVenue: false,
        }),
        ev("out", "2026-12-01T09:00:00Z", { method: "manager", flags: ["manual"] }),
      ],
      shifts,
      TZ,
      later,
    );
    expect(e[0]!.flags).toEqual(["manual", "not_at_venue", "late", "offline"]);
  });
});

describe("buildTimesheets", () => {
  it("adds no_clock for an assigned shift that ended with no event, sums and counts exceptions", () => {
    const sheets = buildTimesheets({
      from: "2026-12-01",
      to: "2026-12-02",
      timeZone: TZ,
      now: later,
      events: [ev("in", "2026-12-01T05:00:00Z"), ev("out", "2026-12-01T09:00:00Z")],
      shifts,
      assignments: [
        { staffId: "usr_a", shiftId: "wsh_1" },
        { staffId: "usr_a", shiftId: "wsh_2" },
      ],
      staffIds: null,
    });
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({
      staffId: "usr_a",
      workedMinutes: 240,
      scheduledMinutes: 480,
      exceptions: 1,
    });
    expect(sheets[0]!.entries.map((x) => [x.shiftId, x.flags])).toEqual([
      ["wsh_1", []],
      ["wsh_2", ["no_clock"]],
    ]);
  });

  it("a shift still to come is not a no_clock entry", () => {
    const sheets = buildTimesheets({
      from: "2026-12-01",
      to: "2026-12-02",
      timeZone: TZ,
      now: at("2026-12-01T12:00:00Z"),
      events: [],
      shifts,
      assignments: [{ staffId: "usr_a", shiftId: "wsh_2" }],
      staffIds: null,
    });
    expect(sheets).toEqual([]);
  });

  it("keeps only the range's local dates and the people asked for (an empty sheet for one with nothing)", () => {
    const sheets = buildTimesheets({
      from: "2026-12-02",
      to: "2026-12-02",
      timeZone: TZ,
      now: later,
      events: [
        ev("in", "2026-12-01T05:00:00Z"),
        ev("out", "2026-12-01T09:00:00Z"),
        ev("in", "2026-12-02T05:00:00Z", { staffId: "usr_b", shiftId: "wsh_2" }),
        ev("out", "2026-12-02T09:00:00Z", { staffId: "usr_b", shiftId: "wsh_2" }),
      ],
      shifts,
      assignments: [],
      staffIds: new Set(["usr_a"]),
    });
    expect(sheets).toEqual([
      {
        staffId: "usr_a",
        from: "2026-12-02",
        to: "2026-12-02",
        entries: [],
        workedMinutes: 0,
        scheduledMinutes: 0,
        exceptions: 0,
      },
    ]);
  });
});

describe("on duty", () => {
  const duty = (id: string, start: string, end: string, venueId = "res_v1"): WorkforceDutyWire => ({
    shiftId: id,
    assignmentId: `wsa_${id}`,
    venueId,
    role: "Coach",
    startsAt: start,
    endsAt: end,
    status: "assigned",
    offSite: false,
    remoteAllowed: false,
  });
  const d = [
    duty("wsh_2", "2026-12-01T10:00:00Z", "2026-12-01T12:00:00Z", "res_v2"),
    duty("wsh_1", "2026-12-01T05:00:00Z", "2026-12-01T09:00:00Z"),
  ];

  it("holds the instant inside the half-open window, widened by the margins", () => {
    expect(dutiesAt(d, at("2026-12-01T06:00:00Z"), 0, 0).map((x) => x.shiftId)).toEqual(["wsh_1"]);
    expect(dutiesAt(d, at("2026-12-01T09:00:00Z"), 0, 0)).toEqual([]);
    expect(dutiesAt(d, at("2026-12-01T09:20:00Z"), 0, 30).map((x) => x.shiftId)).toEqual(["wsh_1"]);
    expect(dutiesAt(d, at("2026-12-01T09:40:00Z"), 30, 30).map((x) => x.shiftId)).toEqual([
      "wsh_2",
    ]);
    expect(dutiesAt(d, at("2026-12-01T09:40:00Z"), 30, 30, "res_v1")).toEqual([]);
  });

  it("checks the margins and reads the clock state", () => {
    expect(checkMargin(undefined, "m")).toBe(0);
    expect(checkMargin(30, "m")).toBe(30);
    expect(() => checkMargin(-1, "m")).toThrow();
    expect(() => checkMargin(241, "m")).toThrow();
    expect(() => checkMargin(1.5, "m")).toThrow();
    expect(isClockedIn("in")).toBe(true);
    expect(isClockedIn("out")).toBe(false);
    expect(isClockedIn(null)).toBe(false);
  });
});
