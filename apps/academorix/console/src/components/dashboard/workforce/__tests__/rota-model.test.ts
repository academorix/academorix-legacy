// Academorix file contract:
// Purpose: pins the duty rota planner's pure rules (ACA-2485): the grid, the counts, the findings,
//          the publish gate, the clocks and the template slot checks.
// Boundary: pure functions only.
// Runtime: node --test

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { WorkforceOpenShift, WorkforcePlanFinding, WorkforceShift } from "@academorix/api";

import {
  buildRotaGrid,
  clockToMinutes,
  daysInPeriod,
  fillableOpenShifts,
  findingsByShift,
  holderOf,
  minutesToClock,
  periodOk,
  publishGate,
  reasonOk,
  roleChoice,
  roleOf,
  rotaCounts,
  shiftDate,
  shiftWindow,
  shiftsPerWeek,
  slotProblems,
  sortSlots,
  weekDays,
  weekdayOf,
  worstSeverity,
} from "../rota-model.ts";

/* The server decides every answer; these functions only arrange it and check a form first. */

const shift = (over: Partial<WorkforceShift> = {}): WorkforceShift => ({
  id: "wsh_1",
  venueId: "res_1",
  role: "Coach",
  startsAt: "2026-11-30T05:00:00.000Z",
  endsAt: "2026-11-30T09:00:00.000Z",
  status: "open",
  offSite: false,
  remoteAllowed: false,
  note: null,
  publishedAt: null,
  version: 1,
  assignments: [],
  ...over,
});

const held = (id: string, staffId: string, over: Partial<WorkforceShift> = {}) =>
  shift({
    id,
    status: "assigned",
    assignments: [
      {
        id: `wsa_${id}`,
        shiftId: id,
        staffId,
        status: "assigned",
        assignedBy: "usr_m",
        createdAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    ...over,
  });

const finding = (over: Partial<WorkforcePlanFinding> = {}): WorkforcePlanFinding => ({
  kind: "rest_too_short",
  severity: "warn",
  staffId: "usr_a",
  shiftId: "wsh_1",
  value: 8,
  limit: 10,
  ...over,
});

// The test's academy is on UTC: the local date is the instant's date.
const dayOf = (iso: string) => iso.slice(0, 10);

describe("dates", () => {
  it("moves a local date by whole days across months and years", () => {
    assert.equal(shiftDate("2026-11-30", 1), "2026-12-01");
    assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
    assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  });

  it("lists the columns from the start day", () => {
    assert.deepEqual(weekDays("2026-11-28", 3), ["2026-11-28", "2026-11-29", "2026-11-30"]);
    assert.equal(weekDays("2026-11-28").length, 7);
  });

  it("numbers weekdays from Sunday, as templates do", () => {
    assert.equal(weekdayOf("2026-11-29"), 0); // a Sunday
    assert.equal(weekdayOf("2026-11-28"), 6); // a Saturday
  });

  it("counts a period's days and keeps it within 92", () => {
    assert.equal(daysInPeriod("2026-11-01", "2026-11-01"), 1);
    assert.equal(daysInPeriod("2026-11-02", "2026-11-01"), 0);
    assert.equal(daysInPeriod("nope", "2026-11-01"), 0);
    assert.equal(periodOk("2026-11-01", "2027-01-31"), true); // 92 days
    assert.equal(periodOk("2026-11-01", "2027-02-01"), false); // 93 days
    assert.equal(periodOk("2026-11-02", "2026-11-01"), false);
  });
});

describe("buildRotaGrid", () => {
  const days = weekDays("2026-11-30", 7);
  const names = new Map([
    ["usr_b", "Zayd"],
    ["usr_a", "Hana"],
  ]);
  const nameOf = (id: string) => names.get(id) ?? id;

  it("puts each held shift in its person's row and day, people by name", () => {
    const grid = buildRotaGrid(
      [
        held("wsh_2", "usr_b", {
          startsAt: "2026-12-01T05:00:00.000Z",
          endsAt: "2026-12-01T07:00:00.000Z",
        }),
        held("wsh_1", "usr_a"),
      ],
      days,
      dayOf,
      nameOf,
    );
    assert.deepEqual(
      grid.rows.map((r) => r.staffId),
      ["usr_a", "usr_b"],
    );
    assert.equal(grid.rows[0]?.cells.get("2026-11-30")?.[0]?.id, "wsh_1");
    assert.equal(grid.rows[1]?.cells.get("2026-12-01")?.[0]?.id, "wsh_2");
    assert.equal(grid.rows[0]?.minutes, 240);
    assert.equal(grid.rows[1]?.minutes, 120);
  });

  it("sends unheld shifts to the open row and counts only live ones", () => {
    const grid = buildRotaGrid(
      [shift({ id: "wsh_o" }), shift({ id: "wsh_c", status: "cancelled" })],
      days,
      dayOf,
    );
    assert.equal(grid.rows.length, 0);
    assert.deepEqual(
      grid.open.get("2026-11-30")?.map((s) => s.id),
      ["wsh_c", "wsh_o"],
    );
    assert.equal(grid.openCount, 1);
  });

  it("ignores a released assignment and leaves out shifts outside the columns", () => {
    const released = shift({
      id: "wsh_r",
      assignments: [
        {
          id: "wsa_r",
          shiftId: "wsh_r",
          staffId: "usr_a",
          status: "released",
          assignedBy: null,
          createdAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    });
    assert.equal(holderOf(released), null);
    const grid = buildRotaGrid(
      [released, held("wsh_x", "usr_a", { startsAt: "2026-12-20T05:00:00.000Z" })],
      days,
      dayOf,
    );
    assert.equal(grid.rows.length, 0);
    assert.equal(grid.openCount, 1);
  });

  it("keeps a cancelled shift in its person's row without counting its hours", () => {
    const grid = buildRotaGrid([held("wsh_1", "usr_a", { status: "cancelled" })], days, dayOf);
    assert.equal(grid.rows[0]?.shifts, 0);
    assert.equal(grid.rows[0]?.minutes, 0);
    assert.equal(grid.rows[0]?.cells.get("2026-11-30")?.length, 1);
  });
});

describe("rotaCounts and open shifts", () => {
  it("counts live shifts, open ones and drafts", () => {
    const c = rotaCounts([
      held("wsh_1", "usr_a", { publishedAt: "2026-11-20T00:00:00.000Z" }),
      shift({ id: "wsh_2" }),
      shift({ id: "wsh_3", status: "cancelled" }),
    ]);
    assert.deepEqual(c, { total: 2, open: 1, filled: 1, drafts: 1 });
  });

  it("offers only open shifts that have not ended, soonest first", () => {
    const base = shift();
    const { assignments: _a, ...open } = base;
    void _a;
    const list: WorkforceOpenShift[] = [
      {
        ...open,
        id: "wsh_late",
        startsAt: "2026-12-02T05:00:00.000Z",
        endsAt: "2026-12-02T08:00:00.000Z",
      },
      {
        ...open,
        id: "wsh_soon",
        startsAt: "2026-12-01T05:00:00.000Z",
        endsAt: "2026-12-01T08:00:00.000Z",
      },
      {
        ...open,
        id: "wsh_over",
        startsAt: "2026-11-01T05:00:00.000Z",
        endsAt: "2026-11-01T08:00:00.000Z",
      },
      { ...open, id: "wsh_gone", status: "cancelled", endsAt: "2026-12-05T08:00:00.000Z" },
    ];
    assert.deepEqual(
      fillableOpenShifts(list, Date.parse("2026-11-30T00:00:00.000Z")).map((s) => s.id),
      ["wsh_soon", "wsh_late"],
    );
  });
});

describe("findings", () => {
  it("groups findings by shift, blocks first, and skips findings with no shift", () => {
    const map = findingsByShift([
      finding({ kind: "rest_too_short", severity: "warn" }),
      finding({ kind: "credential_missing", severity: "block" }),
      finding({ shiftId: null }),
    ]);
    assert.deepEqual(
      map.get("wsh_1")?.map((f) => f.kind),
      ["credential_missing", "rest_too_short"],
    );
    assert.equal(map.size, 1);
  });

  it("names the worst severity, or none", () => {
    assert.equal(worstSeverity(undefined), null);
    assert.equal(worstSeverity([]), null);
    assert.equal(worstSeverity([finding()]), "warn");
    assert.equal(worstSeverity([finding(), finding({ severity: "block" })]), "block");
  });
});

describe("publishGate", () => {
  it("has nothing to publish without drafts, whatever the check says", () => {
    assert.deepEqual(publishGate({ publish: "ready" }, 0, ""), { kind: "nothing" });
    assert.deepEqual(publishGate({ publish: "blocked" }, 0, ""), { kind: "nothing" });
  });

  it("never lets a reason through a block", () => {
    assert.deepEqual(publishGate({ publish: "blocked" }, 3, "a long enough reason"), {
      kind: "blocked",
    });
  });

  it("asks a 10 to 500 character reason over warnings", () => {
    assert.deepEqual(publishGate({ publish: "needs_override" }, 3, "too short"), {
      kind: "override",
      ok: false,
    });
    assert.deepEqual(
      publishGate({ publish: "needs_override" }, 3, "Omar agreed to the extra shift"),
      {
        kind: "override",
        ok: true,
      },
    );
    assert.equal(reasonOk("   short    "), false);
    assert.equal(reasonOk("x".repeat(500)), true);
    assert.equal(reasonOk("x".repeat(501)), false);
  });

  it("publishes at once when the check is clean", () => {
    assert.deepEqual(publishGate({ publish: "ready" }, 2, ""), { kind: "ready" });
  });
});

describe("clocks and shift windows", () => {
  it("turns minutes into clocks and back", () => {
    assert.equal(minutesToClock(0), "00:00");
    assert.equal(minutesToClock(405), "06:45");
    assert.equal(minutesToClock(1440), "24:00");
    assert.equal(clockToMinutes("06:45"), 405);
    assert.equal(clockToMinutes("24:00"), 1440);
    assert.equal(clockToMinutes("24:01"), null);
    assert.equal(clockToMinutes("6:45"), null);
    assert.equal(clockToMinutes(""), null);
  });

  it("makes a shift's wall times and refuses an end before the start", () => {
    assert.deepEqual(shiftWindow("2026-11-30", "06:45", "12:00"), {
      start: "2026-11-30T06:45",
      end: "2026-11-30T12:00",
    });
    assert.deepEqual(shiftWindow("2026-11-30", "18:00", "24:00"), {
      start: "2026-11-30T18:00",
      end: "2026-12-01T00:00",
    });
    assert.equal(shiftWindow("2026-11-30", "12:00", "12:00"), null);
    assert.equal(shiftWindow("2026-11-30", "13:00", "12:00"), null);
    assert.equal(shiftWindow("", "06:00", "12:00"), null);
  });
});

describe("roles and slots", () => {
  it("knows the cover roles the plan check looks for", () => {
    assert.equal(roleChoice("first_aider"), "first_aider");
    assert.equal(roleChoice("safeguarding_lead"), "safeguarding_lead");
    assert.equal(roleChoice("Head coach"), "other");
    assert.equal(roleOf("first_aider", "ignored"), "first_aider");
    assert.equal(roleOf("other", "  Head coach "), "Head coach");
  });

  const slot = { weekday: 6, startMinute: 405, endMinute: 720, role: "Opening", requiredStaff: 1 };

  it("takes a good slot and names what is wrong with a bad one", () => {
    assert.deepEqual(slotProblems(slot), []);
    assert.deepEqual(slotProblems({ ...slot, role: "  " }), ["role"]);
    assert.deepEqual(slotProblems({ ...slot, role: "x".repeat(61) }), ["roleTooLong"]);
    assert.deepEqual(slotProblems({ ...slot, endMinute: 405 }), ["times"]);
    assert.deepEqual(slotProblems({ ...slot, endMinute: 1441 }), ["times"]);
    assert.deepEqual(slotProblems({ ...slot, requiredStaff: 21 }), ["staff"]);
    assert.deepEqual(slotProblems({ ...slot, requiredStaff: null }), []);
  });

  it("orders slots by weekday, start and role, and counts the week's shifts", () => {
    const sorted = sortSlots([
      { ...slot, weekday: 6, startMinute: 900, role: "Closing" },
      { ...slot, weekday: 0, startMinute: 405, role: "Opening" },
      { ...slot, weekday: 6, startMinute: 405, role: "B" },
      { ...slot, weekday: 6, startMinute: 405, role: "A" },
    ]);
    assert.deepEqual(
      sorted.map((s) => `${s.weekday}:${s.startMinute}:${s.role}`),
      ["0:405:Opening", "6:405:A", "6:405:B", "6:900:Closing"],
    );
    assert.equal(shiftsPerWeek([{ requiredStaff: 3 }, { requiredStaff: null }, {}]), 5);
  });
});
