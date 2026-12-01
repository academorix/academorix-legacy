import { describe, expect, it } from "vitest";

import type {
  WorkforceTimesheetEntryWire,
  WorkforceTimesheetWire,
} from "../../../../../../platform/service-kit/contracts/workforce";
import { hoursToPay, insightOf } from "../functions/rules-insight";

/*
 * ACA-937, hours to pay and the workforce insight (rules-insight.ts): pure, no I/O. Hours only: no
 * rate, amount or currency exists in these shapes. Written with the slice; run by the batch box-green.
 */

const entry = (over: Partial<WorkforceTimesheetEntryWire>): WorkforceTimesheetEntryWire => ({
  date: "2026-11-02",
  shiftId: "wsh_1",
  inEventId: "wck_1",
  outEventId: "wck_2",
  inAt: "2026-11-02T05:00:00.000Z",
  outAt: "2026-11-02T07:00:00.000Z",
  workedMinutes: 120,
  scheduledMinutes: 120,
  flags: [],
  ...over,
});

const sheet = (
  staffId: string,
  entries: WorkforceTimesheetEntryWire[],
  scheduledMinutes = 0,
  exceptions = 0,
): WorkforceTimesheetWire => ({
  staffId,
  from: "2026-11-01",
  to: "2026-11-30",
  entries,
  workedMinutes: entries.reduce((n, e) => n + e.workedMinutes, 0),
  scheduledMinutes,
  exceptions,
});

describe("hoursToPay", () => {
  it("sums worked, overtime and outside-shift minutes per person, the most worked first", () => {
    const out = hoursToPay([
      sheet("usr_b", [entry({ workedMinutes: 60 })], 120),
      sheet(
        "usr_a",
        [
          entry({ workedMinutes: 150, scheduledMinutes: 120, flags: ["overtime"] }),
          entry({ date: "2026-11-03", shiftId: null, scheduledMinutes: null, workedMinutes: 30 }),
        ],
        120,
        1,
      ),
    ]);
    expect(out.people).toEqual([
      {
        staffId: "usr_a",
        workedMinutes: 180,
        scheduledMinutes: 120,
        overtimeMinutes: 30,
        outsideShiftMinutes: 30,
        daysWorked: 2,
        openEntries: 0,
        exceptions: 1,
        ready: true,
      },
      {
        staffId: "usr_b",
        workedMinutes: 60,
        scheduledMinutes: 120,
        overtimeMinutes: 0,
        outsideShiftMinutes: 0,
        daysWorked: 1,
        openEntries: 0,
        exceptions: 0,
        ready: true,
      },
    ]);
    expect(out.totals).toEqual({
      people: 2,
      workedMinutes: 240,
      scheduledMinutes: 240,
      overtimeMinutes: 30,
      outsideShiftMinutes: 30,
      openEntries: 0,
      exceptions: 1,
      ready: 2,
    });
  });

  it("a missing or running side keeps a person's hours from being ready", () => {
    const out = hoursToPay([
      sheet("usr_a", [
        entry({ outEventId: null, outAt: null, workedMinutes: 0, flags: ["missing_out"] }),
      ]),
      sheet("usr_b", [entry({ flags: ["in_progress"], workedMinutes: 0 })]),
      sheet("usr_c", [entry({ flags: ["late", "manual"] })]),
      sheet("usr_d", []),
    ]);
    expect(out.people.map((p) => [p.staffId, p.openEntries, p.ready])).toEqual([
      ["usr_c", 0, true],
      ["usr_a", 1, false],
      ["usr_b", 1, false],
    ]);
    expect(out.totals.ready).toBe(1);
  });

  it("answers minutes only: no rate, amount or currency field", () => {
    const keys = Object.keys(hoursToPay([sheet("usr_a", [entry({})])]).people[0]!);
    for (const k of keys) expect(k).not.toMatch(/rate|amount|pay|currency|salary/i);
  });
});

describe("insightOf", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 10, 2, h));

  it("counts shifts, tasks, checklists, hours and requests", () => {
    const n = insightOf({
      today: "2026-11-03",
      shifts: [
        { status: "assigned", startsAt: at(5), endsAt: at(7) },
        { status: "open", startsAt: at(8), endsAt: at(9) },
        { status: "cancelled", startsAt: at(10), endsAt: at(12) },
      ],
      tasks: [
        { state: "open", dueOn: "2026-11-02" },
        { state: "open", dueOn: "2026-11-03" },
        { state: "done", dueOn: "2026-11-02" },
        { state: "cancelled", dueOn: "2026-11-01" },
      ],
      checklists: [{ complete: true }, { complete: false }],
      sheets: [
        sheet("usr_a", [
          entry({ flags: ["late"] }),
          entry({ workedMinutes: 0, inEventId: null, outEventId: null, flags: ["no_clock"] }),
        ]),
      ],
      pendingLeave: 2,
      pendingSwaps: 1,
    });
    expect(n).toEqual({
      shifts: {
        total: 3,
        open: 1,
        assigned: 1,
        cancelled: 1,
        plannedMinutes: 180,
        filledPercent: 50,
      },
      tasks: { total: 4, open: 2, done: 1, cancelled: 1, overdue: 1, donePercent: 33 },
      checklists: { total: 2, complete: 1 },
      hours: {
        workedMinutes: 120,
        overtimeMinutes: 0,
        openEntries: 0,
        exceptions: 0,
        late: 1,
        noClock: 1,
      },
      requests: { pendingLeave: 2, pendingSwaps: 1 },
    });
  });

  it("answers null shares for an empty range", () => {
    const n = insightOf({
      today: "2026-11-03",
      shifts: [],
      tasks: [],
      checklists: [],
      sheets: [],
      pendingLeave: 0,
      pendingSwaps: 0,
    });
    expect(n.shifts.filledPercent).toBeNull();
    expect(n.tasks.donePercent).toBeNull();
  });
});
