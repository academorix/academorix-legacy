import { describe, expect, it } from "vitest";

import {
  attendanceHistoryAthleteRefs,
  parseHistoryStart,
  validateAttendanceHistoryImport,
  validateSessionHistoryImport,
  type AttendanceHistoryContext,
  type SessionHistoryContext,
} from "../history-import";

const ctx: SessionHistoryContext = {
  teams: [
    { id: "tea_a", name: "U10 Blue" },
    { id: "tea_b", name: "U12 Red" },
    { id: "tea_c", name: "U12 red" },
  ],
  timeZone: "Asia/Dubai",
  now: "2026-11-10T12:00:00Z",
  seasonEndsOn: "2026-06-30",
  existing: new Set(["old-2"]),
};
const HEAD = "external_id,team,kind,title,start,duration_minutes,location,status";

describe("validateSessionHistoryImport", () => {
  it("reads academy-local starts as that zone's instant", () => {
    expect(parseHistoryStart("2026-03-03 17:00", "Asia/Dubai")?.toISOString()).toBe(
      "2026-03-03T13:00:00.000Z",
    );
    expect(parseHistoryStart("2026-02-30 17:00", "Asia/Dubai")).toBeNull();
    expect(parseHistoryStart("2026-03-03T17:00:00+04:00", "UTC")?.toISOString()).toBe(
      "2026-03-03T13:00:00.000Z",
    );
    expect(parseHistoryStart("tomorrow", "UTC")).toBeNull();
  });

  it("creates typed rows from CSV with defaults", () => {
    const r = validateSessionHistoryImport(
      { csv: `${HEAD}\nold-1,u10 blue,,Training,2026-03-03 17:00,,Pitch 1,` },
      ctx,
    );
    expect(r.valid).toBe(1);
    expect(r.rows[0]!.row).toMatchObject({
      externalId: "old-1",
      teamId: "tea_a",
      kind: "training",
      durationMinutes: 60,
      venue: "Pitch 1",
      status: "scheduled",
      endsAt: "2026-03-03T14:00:00.000Z",
    });
  });

  it("takes JSON rows with the same keys", () => {
    const r = validateSessionHistoryImport(
      {
        rows: [
          {
            external_id: "j1",
            team: "tea_b",
            title: "T",
            start: "2026-03-03 17:00",
            duration_minutes: 90,
          },
        ],
      },
      ctx,
    );
    expect(r.valid).toBe(1);
    expect(r.rows[0]!.row!.durationMinutes).toBe(90);
  });

  it("refuses the future, the too old, after the season, unknown and ambiguous teams", () => {
    const r = validateSessionHistoryImport(
      {
        csv: [
          HEAD,
          "f1,U10 Blue,training,T,2026-11-10 15:00,60,,",
          "f2,U10 Blue,training,T,2010-01-01 15:00,60,,",
          "f3,U10 Blue,training,T,2026-09-01 15:00,60,,",
          "f4,U12 Red,training,T,2026-03-03 15:00,60,,",
          "f5,Nobody,training,T,2026-03-03 15:00,60,,",
          "f6,U10 Blue,camp,T,2026-03-03 15:00,4,,paused",
        ].join("\n"),
      },
      ctx,
    );
    expect(r.rows.map((x) => x.errors.map((e) => e.field))).toEqual([
      ["start"],
      ["start"],
      ["start"],
      ["team"],
      ["team"],
      ["kind", "duration_minutes", "status"],
    ]);
    expect(r.valid).toBe(0);
  });

  it("is idempotent: loaded ids count as existing, repeats in the file are errors", () => {
    const r = validateSessionHistoryImport(
      {
        csv: [
          HEAD,
          "old-2,U10 Blue,training,T,2026-03-03 15:00,60,,",
          "new-1,U10 Blue,training,T,2026-03-04 15:00,60,,",
          "new-1,U10 Blue,training,T,2026-03-05 15:00,60,,",
        ].join("\n"),
      },
      ctx,
    );
    expect([r.valid, r.existing, r.invalid]).toEqual([1, 1, 1]);
  });

  it("limits rows and flags missing columns", () => {
    expect(validateSessionHistoryImport({ csv: "team,title\nA,B" }, ctx).fileErrors[0]).toMatch(
      /external_id/,
    );
    const many = [
      HEAD,
      ...Array.from({ length: 1001 }, (_, i) => `x${i},U10 Blue,training,T,2026-03-03 15:00,60,,`),
    ];
    expect(validateSessionHistoryImport({ csv: many.join("\n") }, ctx).fileErrors[0]).toMatch(
      /1000/,
    );
    expect(validateSessionHistoryImport({}, ctx).fileErrors[0]).toMatch(/empty/);
  });
});

describe("validateAttendanceHistoryImport", () => {
  const actx: AttendanceHistoryContext = {
    sessions: new Map([
      ["old-1", { eventId: "evt_1", status: "scheduled", athleteIds: ["ath_1", "ath_2"] }],
      ["old-x", { eventId: "evt_2", status: "cancelled" }],
    ]),
    athletes: new Map([
      ["ATH-000123", "ath_1"],
      ["ath_2", "ath_2"],
      ["ath_3", "ath_3"],
    ]),
    existing: new Map([["evt_1:ath_2", "absent"]]),
  };

  it("resolves sessions and athletes by reference", () => {
    const csv = "external_id,athlete,status,note\nold-1,ath-000123,Late,traffic";
    expect(attendanceHistoryAthleteRefs({ csv })).toEqual(["ath-000123"]);
    const r = validateAttendanceHistoryImport({ csv }, actx);
    expect(r.rows[0]!.row).toEqual({
      externalId: "old-1",
      eventId: "evt_1",
      athleteId: "ath_1",
      status: "late",
      note: "traffic",
    });
  });

  it("refuses unknown sessions, cancelled sessions, unknown athletes and bad statuses", () => {
    const r = validateAttendanceHistoryImport(
      {
        csv: [
          "external_id,athlete,status",
          "nope,ATH-000123,present",
          "old-x,ATH-000123,present",
          "old-1,ath_9,present",
          "old-1,ATH-000123,here",
        ].join("\n"),
      },
      actx,
    );
    expect(r.rows.map((x) => x.errors.map((e) => e.field))).toEqual([
      ["external_id"],
      ["external_id"],
      ["athlete"],
      ["status"],
    ]);
  });

  it("refuses an athlete who isn't on the session's team roster", () => {
    const r = validateAttendanceHistoryImport(
      { csv: "external_id,athlete,status\nold-1,ath_3,present" },
      actx,
    );
    expect(r.rows[0]!.errors.map((e) => e.field)).toEqual(["athlete"]);
  });

  it("re-runs: the same mark exists, a different one is refused, a pair twice is refused", () => {
    const r = validateAttendanceHistoryImport(
      {
        csv: [
          "external_id,athlete,status",
          "old-1,ath_2,absent",
          "old-1,ath_2,present",
          "old-1,ATH-000123,present",
          "old-1,ATH-000123,present",
        ].join("\n"),
      },
      actx,
    );
    expect([r.valid, r.existing, r.invalid]).toEqual([1, 1, 2]);
  });
});
