import { describe, expect, it } from "vitest";

import {
  ATTENDANCE_ORDER,
  attendanceOpen,
  markAll,
  registerMarks,
  registerModel,
  setMark,
  type RegisterRosterEntry,
} from "../attendance-register";
import type { Id } from "../../core/ids";
import type { AttendanceMark, AttendanceSheet } from "../schedule";

const aid = (n: string) => n as Id<"athlete">;
const person = (id: string, firstName: string, lastName: string): RegisterRosterEntry => ({
  athlete: { id: aid(id), firstName, lastName },
});
const mark = (id: string, status: AttendanceMark["status"], note: string | null = null) =>
  ({ athleteId: aid(id), status, method: "qr", note }) satisfies AttendanceMark;

const roster = [
  person("a2", "Zed", "Ng"),
  person("a1", "Amal", "Haddad"),
  person("a3", "Amal", "Bell"),
];

function sheet(over: Partial<AttendanceSheet> = {}): AttendanceSheet {
  return {
    eventId: "e1" as Id<"event">,
    state: "draft",
    marks: [],
    submittedBy: null,
    submittedAt: null,
    confirmedBy: null,
    version: 1,
    ...over,
  };
}

describe("ATTENDANCE_ORDER", () => {
  it("lists the four statuses in display order", () => {
    expect([...ATTENDANCE_ORDER]).toEqual(["present", "late", "absent", "excused"]);
  });
});

describe("registerModel", () => {
  it("has a row per roster athlete, ordered by first then last name", () => {
    const m = registerModel(sheet(), roster);
    expect(m.rows.map((r) => r.athleteId)).toEqual(["a3", "a1", "a2"]);
    expect(m.total).toBe(3);
  });

  it("leaves athletes without a mark unmarked, never absent", () => {
    const m = registerModel(sheet({ marks: [mark("a1", "late")] }), roster);
    expect(m.rows.find((r) => r.athleteId === "a2")?.status).toBeNull();
    expect(m.counts).toEqual({ present: 0, late: 1, absent: 0, excused: 0 });
    expect(m.marked).toBe(1);
    expect(m.unmarked).toBe(2);
    expect(m.complete).toBe(false);
    expect(m.canSubmit).toBe(false);
  });

  it("keeps a sheet mark for an athlete no longer on the roster, after the roster rows", () => {
    const m = registerModel(
      sheet({ marks: [mark("gone", "present"), mark("a1", "absent")] }),
      roster,
    );
    const last = m.rows[m.rows.length - 1];
    expect(last).toMatchObject({ athleteId: "gone", status: "present", onRoster: false });
    expect(m.total).toBe(4);
  });

  it("counts an unknown status as not marked", () => {
    const bad = { ...mark("a1", "present"), status: "bogus" } as unknown as AttendanceMark;
    const m = registerModel(sheet({ marks: [bad] }), roster);
    expect(m.counts).toEqual({ present: 0, late: 0, absent: 0, excused: 0 });
    expect(m.marked).toBe(0);
  });

  it("de-duplicates a roster athlete and lets the last mark win", () => {
    const m = registerModel(sheet({ marks: [mark("a1", "absent"), mark("a1", "excused")] }), [
      ...roster,
      person("a1", "Amal", "Haddad"),
    ]);
    expect(m.total).toBe(3);
    expect(m.rows.find((r) => r.athleteId === "a1")?.status).toBe("excused");
  });

  it("can submit only when every athlete is marked and the sheet is editable", () => {
    const all = roster.map((r) => mark(r.athlete.id, "present"));
    expect(registerModel(sheet({ marks: all }), roster).canSubmit).toBe(true);
    expect(registerModel(sheet(), []).canSubmit).toBe(false);
    expect(registerModel(sheet({ marks: all, state: "rejected" }), roster).canSubmit).toBe(true);
  });

  it("is read-only once submitted or confirmed, or when the session is cancelled", () => {
    expect(registerModel(sheet({ state: "draft" }), roster).readOnly).toBe(false);
    expect(registerModel(sheet({ state: "submitted" }), roster).readOnly).toBe(true);
    expect(registerModel(sheet({ state: "confirmed" }), roster).readOnly).toBe(true);
    expect(registerModel(sheet(), roster, { eventStatus: "cancelled" }).readOnly).toBe(true);
    const session = { status: "cancelled" } as NonNullable<AttendanceSheet["session"]>;
    expect(registerModel(sheet({ session }), roster).readOnly).toBe(true);
  });

  it("keeps the note and method of an existing mark", () => {
    const m = registerModel(sheet({ marks: [mark("a1", "excused", "flu")] }), roster);
    expect(m.rows.find((r) => r.athleteId === "a1")).toMatchObject({ method: "qr", note: "flu" });
  });
});

describe("setMark", () => {
  it("sets one status as a manual mark and recounts", () => {
    const m = setMark(
      registerModel(sheet({ marks: [mark("a1", "late")] }), roster),
      aid("a1"),
      "present",
    );
    const row = m.rows.find((r) => r.athleteId === "a1");
    expect(row).toMatchObject({ status: "present", method: "manual" });
    expect(m.counts.present).toBe(1);
    expect(m.counts.late).toBe(0);
  });

  it("ignores an unknown athlete and a read-only register", () => {
    const m = registerModel(sheet(), roster);
    expect(setMark(m, aid("nobody"), "present")).toBe(m);
    const locked = registerModel(sheet({ state: "confirmed" }), roster);
    expect(setMark(locked, aid("a1"), "present")).toBe(locked);
  });
});

describe("markAll", () => {
  const base = () => registerModel(sheet({ marks: [mark("a1", "absent")] }), roster);

  it("fills only the unmarked athletes by default", () => {
    const m = markAll(base(), "present");
    expect(m.rows.find((r) => r.athleteId === "a1")?.status).toBe("absent");
    expect(m.counts).toEqual({ present: 2, late: 0, absent: 1, excused: 0 });
    expect(m.complete).toBe(true);
  });

  it("overwrites every mark only when asked to", () => {
    const m = markAll(base(), "late", { overwrite: true });
    expect(m.counts).toEqual({ present: 0, late: 3, absent: 0, excused: 0 });
    expect(m.rows.every((r) => r.method === "manual")).toBe(true);
  });

  it("leaves a read-only register and an unknown status alone", () => {
    const locked = registerModel(sheet({ state: "submitted" }), roster);
    expect(markAll(locked, "present", { overwrite: true })).toBe(locked);
    const m = base();
    expect(markAll(m, "bogus" as never)).toBe(m);
  });

  it("does not change the model it is given", () => {
    const m = base();
    markAll(m, "present", { overwrite: true });
    expect(m.counts.absent).toBe(1);
  });
});

describe("registerMarks", () => {
  it("returns the marked athletes only, keeping notes", () => {
    const m = markAll(
      registerModel(sheet({ marks: [mark("a1", "excused", "flu")] }), roster),
      "present",
    );
    const out = registerMarks(m);
    expect(out).toHaveLength(3);
    expect(out.find((o) => o.athleteId === "a1")).toEqual({
      athleteId: "a1",
      status: "excused",
      method: "qr",
      note: "flu",
    });
    expect(registerMarks(registerModel(sheet(), roster))).toEqual([]);
  });
});

describe("attendanceOpen", () => {
  const startsAt = "2026-10-01T16:00:00Z";
  const endsAt = "2026-10-01T17:00:00Z";
  const at = (iso: string) => new Date(iso);

  it("opens 30 minutes before the start", () => {
    expect(attendanceOpen({ startsAt }, at("2026-10-01T15:29:59Z"))).toBe(false);
    expect(attendanceOpen({ startsAt }, at("2026-10-01T15:30:00Z"))).toBe(true);
  });

  it("takes its own lead time", () => {
    expect(
      attendanceOpen({ startsAt }, at("2026-10-01T15:00:00Z"), { opensBeforeMinutes: 60 }),
    ).toBe(true);
  });

  it("never closes without a close rule or an end time", () => {
    expect(attendanceOpen({ startsAt, endsAt }, at("2026-12-01T00:00:00Z"))).toBe(true);
    expect(attendanceOpen({ startsAt }, at("2026-12-01T00:00:00Z"), { closeAfterHours: 2 })).toBe(
      true,
    );
  });

  it("closes after the end plus the close hours", () => {
    const o = { closeAfterHours: 2 };
    expect(attendanceOpen({ startsAt, endsAt }, at("2026-10-01T19:00:00Z"), o)).toBe(true);
    expect(attendanceOpen({ startsAt, endsAt }, at("2026-10-01T19:00:01Z"), o)).toBe(false);
  });

  it("is closed for an unreadable date", () => {
    expect(attendanceOpen({ startsAt: "soon" }, at("2026-10-01T16:00:00Z"))).toBe(false);
    expect(
      attendanceOpen({ startsAt, endsAt: "later" }, at("2026-10-01T16:30:00Z"), {
        closeAfterHours: 1,
      }),
    ).toBe(false);
    expect(attendanceOpen({ startsAt }, new Date(Number.NaN))).toBe(false);
  });
});
