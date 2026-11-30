import { describe, expect, it } from "vitest";

import {
  MAX_PAIR_MINUTES,
  pairClock,
  periodBoard,
  permille,
  todayBoard,
  type CoverFacts,
  type InsightClock,
  type InsightShift,
} from "../functions/rules-insight-board.function";

/* W13 (ACA-1358): the pure insight board rules. Ids, counts and whole minutes only. */

const at = (hhmm: string) => new Date(`2026-11-20T${hhmm}:00Z`);
const shift = (
  id: string,
  venueId: string,
  from: string,
  to: string,
  extra: Partial<InsightShift> = {},
): InsightShift => ({
  id,
  venueId,
  startsAt: at(from),
  endsAt: at(to),
  status: "assigned",
  ...extra,
});
const ev = (
  staffId: string,
  kind: "in" | "out",
  hhmm: string,
  shiftId: string | null = null,
  flags: string[] = [],
): InsightClock => ({ staffId, kind, at: at(hhmm), flags, shiftId });
const none: CoverFacts = { firstAid: false, safeguardingLead: false, lapsing: [] };

describe("pairClock", () => {
  it("pairs an in with the next out and counts what is left open or stray", () => {
    const r = pairClock([
      ev("u1", "in", "08:00", "s1"),
      ev("u1", "out", "10:30", "s1"),
      ev("u2", "out", "09:00"),
      ev("u3", "in", "09:00"),
    ]);
    expect(r.pairs).toEqual([{ staffId: "u1", shiftId: "s1", minutes: 150, start: at("08:00") }]);
    expect(r.strayOuts).toBe(1);
    expect(r.openIns).toBe(1);
    expect([...r.open.keys()]).toEqual(["u3"]);
  });

  it("does not count a pair longer than sixteen hours (a forgotten clock-out)", () => {
    const r = pairClock([
      { ...ev("u1", "in", "00:00"), at: new Date("2026-11-19T00:00:00Z") },
      ev("u1", "out", "10:00"),
    ]);
    expect(r.pairs).toEqual([]);
    expect(r.openIns).toBe(1);
    expect(MAX_PAIR_MINUTES).toBe(960);
  });
});

describe("todayBoard", () => {
  const shifts = [
    shift("s1", "v1", "08:00", "12:00"),
    shift("s2", "v1", "08:00", "12:00"),
    shift("s3", "v1", "13:00", "17:00"),
    shift("s4", "v2", "08:00", "12:00", { status: "open" }),
    shift("sx", "v2", "08:00", "12:00", { status: "cancelled" }),
  ];
  const assignments = [
    { shiftId: "s1", staffId: "u1" },
    { shiftId: "s2", staffId: "u2" },
    { shiftId: "s3", staffId: "u1" },
  ];

  it("counts who is in, who is late, the shifts nobody holds and the first aiders in", () => {
    const b = todayBoard({
      now: at("09:00"),
      shifts,
      assignments,
      clocks: [ev("u1", "in", "08:05", "s1", ["late"])],
      graceMinutes: 15,
      cover: new Map([
        ["u1", { ...none, firstAid: true }],
        ["u2", none],
      ]),
    });
    const v1 = b.venues.find((v) => v.venueId === "v1")!;
    expect(v1).toMatchObject({
      expected: 2,
      inCount: 1,
      inStaffIds: ["u1"],
      lateCount: 1,
      lateStaffIds: ["u2"],
      arrivedLate: 1,
      liveShifts: 2,
      firstAiderOnSite: true,
      firstAiderStaffIds: ["u1"],
      safeguardingLeadOnSite: false,
      plannedMinutes: 720,
      workedMinutes: 55,
    });
    expect(v1.coverGaps).toEqual(["safeguarding_lead"]);
    const v2 = b.venues.find((v) => v.venueId === "v2")!;
    expect(v2.emptyShiftIds).toEqual(["s4"]);
    expect(v2.coverGaps).toEqual(["first_aider", "safeguarding_lead"]);
    expect(b.totals).toMatchObject({
      lateCount: 1,
      emptyShifts: 1,
      liveShifts: 3,
      plannedMinutes: 720,
      workedMinutes: 55,
      workedShare: 76,
      venuesWithoutFirstAider: 1,
      venuesWithoutSafeguardingLead: 2,
    });
  });

  it("is not late inside the grace, and a person who clocked out is not in", () => {
    const b = todayBoard({
      now: at("08:10"),
      shifts,
      assignments,
      clocks: [ev("u2", "in", "08:01", "s2"), ev("u2", "out", "08:05", "s2")],
      graceMinutes: 15,
      cover: null,
    });
    const v1 = b.venues.find((v) => v.venueId === "v1")!;
    expect(v1.lateCount).toBe(0);
    expect(v1.inCount).toBe(0);
    expect(v1.workedMinutes).toBe(4);
  });

  it("is late after the grace when the only event is a clock-out", () => {
    const b = todayBoard({
      now: at("09:00"),
      shifts: [shift("s1", "v1", "08:00", "12:00")],
      assignments: [{ shiftId: "s1", staffId: "u1" }],
      clocks: [ev("u1", "out", "08:30", "s1")],
      graceMinutes: 15,
      cover: null,
    });
    expect(b.venues[0]!.lateStaffIds).toEqual(["u1"]);
  });

  it("never reads an event after the moment the board is for", () => {
    const b = todayBoard({
      now: at("09:00"),
      shifts: [shift("s1", "v1", "08:00", "12:00")],
      assignments: [{ shiftId: "s1", staffId: "u1" }],
      clocks: [ev("u1", "in", "08:00", "s1"), ev("u1", "out", "10:00", "s1")],
      graceMinutes: 15,
      cover: null,
    });
    const v = b.venues[0]!;
    expect(v.inStaffIds).toEqual(["u1"]);
    expect(v.workedMinutes).toBe(60);
  });

  it("answers null cover, no first aiders and no gaps when safety was not asked", () => {
    const b = todayBoard({
      now: at("09:00"),
      shifts,
      assignments,
      clocks: [ev("u1", "in", "08:00", "s1")],
      graceMinutes: 15,
      cover: null,
    });
    for (const v of b.venues) {
      expect(v.firstAiderOnSite).toBeNull();
      expect(v.safeguardingLeadOnSite).toBeNull();
      expect(v.firstAiderStaffIds).toEqual([]);
      expect(v.coverGaps).toEqual([]);
    }
    expect(b.totals.venuesWithoutFirstAider).toBeNull();
    expect(b.totals.venuesWithoutSafeguardingLead).toBeNull();
  });

  it("leaves a shift that is over out of the empty list, and has no share with nothing planned", () => {
    const b = todayBoard({
      now: at("14:00"),
      shifts: [shift("a", "v1", "08:00", "12:00"), shift("b", "v1", "13:00", "17:00")],
      assignments: [],
      clocks: [],
      graceMinutes: 15,
      cover: null,
    });
    expect(b.venues[0]!.emptyShiftIds).toEqual(["b"]);
    expect(b.totals.workedShare).toBeNull();
  });
});

describe("periodBoard", () => {
  it("sets hours against the plan, punctuality, swaps and lapsing credentials", () => {
    const b = periodBoard({
      shifts: [shift("s1", "v1", "08:00", "12:00"), shift("s2", "v1", "13:00", "15:00")],
      assignments: [
        { shiftId: "s1", staffId: "u1" },
        { shiftId: "s1", staffId: "u2" },
      ],
      clocks: [
        ev("u1", "in", "08:00", "s1"),
        ev("u1", "out", "12:00", "s1"),
        ev("u2", "in", "08:30", "s1", ["late", "manual"]),
        ev("u2", "out", "11:30", "s1"),
      ],
      swaps: [
        { state: "approved", createdAt: at("07:00") },
        { state: "asked", createdAt: at("07:00") },
      ],
      cover: new Map([
        [
          "u1",
          {
            ...none,
            lapsing: [{ kind: "first_aid", status: "expiring" as const, expiresOn: "2026-12-01" }],
          },
        ],
      ]),
    });
    expect(b.plannedMinutes).toBe(480);
    expect(b.workedMinutes).toBe(420);
    expect(b.workedShare).toBe(875);
    expect(b.byVenue).toEqual([{ venueId: "v1", plannedMinutes: 480, workedMinutes: 420 }]);
    expect(b).toMatchObject({
      arrivals: 2,
      lateArrivals: 1,
      onTimeShare: 500,
      flaggedEvents: 1,
      manualEvents: 1,
      emptyShifts: 1,
      swapsAsked: 2,
      swapsFilled: 1,
      filledShare: 500,
    });
    expect(b.lapsing).toEqual([
      { staffId: "u1", kind: "first_aid", status: "expiring", expiresOn: "2026-12-01" },
    ]);
  });

  it("has no shares with nothing to share, and no lapsing list without cover facts", () => {
    const b = periodBoard({ shifts: [], assignments: [], clocks: [], swaps: [], cover: null });
    expect(b.workedShare).toBeNull();
    expect(b.onTimeShare).toBeNull();
    expect(b.filledShare).toBeNull();
    expect(b.lapsing).toEqual([]);
    expect(permille(1, 3)).toBe(333);
  });

  it("never carries a name or a note: ids, counts and minutes only", () => {
    const b = periodBoard({
      shifts: [shift("s1", "v1", "08:00", "12:00")],
      assignments: [{ shiftId: "s1", staffId: "u1" }],
      clocks: [ev("u1", "in", "08:00", "s1"), ev("u1", "out", "12:00", "s1")],
      swaps: [],
      cover: null,
    });
    expect(Object.keys(b).sort()).not.toContain("names");
    expect(JSON.stringify(b)).not.toMatch(/name|note|reason/i);
  });
});
