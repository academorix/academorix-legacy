import { describe, expect, it } from "vitest";

import { attendanceAtRisk, coachWorkload, type RiskRegister } from "../coach-insights";

const DAY = 86_400_000;
const today = Date.parse("2026-10-19T00:00:00Z");
const at = (days: number, hours = 17) =>
  new Date(today + days * DAY + hours * 3_600_000).toISOString();
const session = (days: number, length = 1.5, status = "scheduled", athletes = 12) => ({
  startsAt: at(days),
  endsAt: new Date(Date.parse(at(days)) + length * 3_600_000).toISOString(),
  status,
  athletes,
});

describe("coachWorkload (C1)", () => {
  it("counts this week's sessions, hours and athlete places against the 4-week average", () => {
    const w = coachWorkload(
      [session(0), session(2), session(6), session(7), session(-1), session(-8), session(-29)],
      today,
    );
    expect(w.week).toEqual({ sessions: 3, hours: 4.5, athletes: 36 });
    // two sessions across the 4 previous weeks (day -29 is outside them)
    expect(w.average).toEqual({ sessions: 0.5, hours: 0.8, athletes: 6 });
    expect(w.overLimit).toBe(false);
  });

  it("ignores cancelled sessions", () => {
    expect(coachWorkload([session(1, 2, "cancelled")], today).week.sessions).toBe(0);
  });

  it("flags only above 25 hours", () => {
    const five = [0, 1, 2, 3, 4].map((d) => session(d, 5));
    expect(coachWorkload(five, today).overLimit).toBe(false); // exactly 25
    expect(coachWorkload([...five, session(5, 0.5)], today).overLimit).toBe(true);
  });
});

const reg = (
  eventId: string,
  days: number,
  marks: Record<string, string>,
  state = "confirmed",
  teamId = "team_1",
): RiskRegister => ({
  eventId,
  teamId,
  startsAt: at(days),
  state,
  marks: Object.entries(marks).map(([athleteId, status]) => ({ athleteId, status })),
});

describe("attendanceAtRisk (C3)", () => {
  it("lists an athlete who missed 2 of their last 3", () => {
    const r = attendanceAtRisk([
      reg("e1", -10, { a: "present", b: "absent" }),
      reg("e2", -7, { a: "absent", b: "present" }),
      reg("e3", -3, { a: "absent", b: "present" }),
    ]);
    expect(r).toEqual([
      { athleteId: "a", teamId: "team_1", missed: 2, of: 3, lastAttendedAt: at(-10) },
    ]);
  });

  it("looks only at the last 3: older misses no longer count", () => {
    const r = attendanceAtRisk([
      reg("e1", -20, { a: "absent" }),
      reg("e2", -14, { a: "absent" }),
      reg("e3", -7, { a: "present" }),
      reg("e4", -3, { a: "present" }),
      reg("e5", -1, { a: "absent" }),
    ]);
    expect(r).toEqual([]);
  });

  it("excused is not a miss, and draft or rejected registers are ignored", () => {
    expect(
      attendanceAtRisk([
        reg("e1", -7, { a: "excused" }),
        reg("e2", -3, { a: "absent" }),
        reg("e3", -1, { a: "absent" }, "draft"),
        reg("e4", -2, { a: "absent" }, "rejected"),
      ]),
    ).toEqual([]);
  });

  it("skips sessions without a mark and reports the newest team; most misses first", () => {
    const r = attendanceAtRisk([
      reg("e1", -9, { a: "absent", b: "absent" }),
      reg("e2", -6, { b: "absent" }),
      reg("e3", -2, { a: "absent", b: "absent" }, "submitted", "team_2"),
    ]);
    expect(r.map((x) => [x.athleteId, x.missed, x.of, x.teamId])).toEqual([
      ["b", 3, 3, "team_2"],
      ["a", 2, 2, "team_2"],
    ]);
    expect(r[0]!.lastAttendedAt).toBeNull();
  });
});
