import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { dayFromNow, opsWorld, type OpsWorld } from "../scheduling/test-world";

/*
 * Row MS-1e: undo for a session-history import. Attendance previews and runs it; scheduling holds the batch and removes the
 * sessions. Only the sessions the import created and nothing depends on go: a session with attendance marks stays, with the reason.
 * An import is undone once, only by an owner or admin, and only after the person confirms.
 */

let w: OpsWorld;

const outcome = async (p: Promise<unknown>): Promise<[string, string]> => {
  try {
    await p;
    return ["ok", ""];
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return [err.code ?? String(e), errorCodeOf(err.details) ?? ""];
  }
};

/** Loads two history sessions (one gets a mark) and answers the run's batch and session ids. */
async function load(tag: string) {
  const r = await scheduling.importSessionHistory(
    {
      idempotencyKey: idem(),
      dryRun: false,
      csv: [
        "external_id,team,title,start,duration_minutes,status",
        `${tag}-1,U10 Boys,Old training,${dayFromNow(-9)} 17:00,60,`,
        `${tag}-2,U10 Boys,Old training two,${dayFromNow(-8)} 17:00,60,`,
      ].join("\n"),
    },
    { authData: w.owner },
  );
  if (!r.batchId || r.created.length !== 2) throw new Error("the history was not loaded");
  const sessions = await scheduling.importedSessions(
    { externalIds: [`${tag}-1`, `${tag}-2`] },
    { authData: w.owner },
  );
  const id = (x: string) => sessions.sessions.find((s) => s.externalId === `${tag}-${x}`)!.eventId;
  return { batchId: r.batchId, first: id("1"), second: id("2"), tag };
}

const mark = (tag: string, athlete: string) =>
  attendance.importAttendanceHistory(
    {
      idempotencyKey: idem(),
      dryRun: false,
      csv: ["external_id,athlete,status,note", `${tag}-1,${athlete},present,`].join("\n"),
    },
    { authData: w.owner },
  );

beforeAll(async () => {
  w = await opsWorld("attundo");
});

describe("undo of a session history import (MS-1e)", () => {
  it("a run is recorded, and the preview says what goes and what stays, changing nothing", async () => {
    const b = await load("u1");
    await mark(b.tag, w.u10.athletes[0]!);
    const p = await attendance.undoImportPreview({ batchId: b.batchId }, { authData: w.owner });
    expect(p).toMatchObject({ undoable: true, willRemove: 1, willKeep: 1 });
    // The preview says what the check does not cover, so the person reads it before confirming.
    expect(p.limits).toMatch(/not checked/);
    expect(p.kept).toEqual([{ sessionId: b.first, reasons: ["In use: 1 attendance mark"] }]);
    const again = await attendance.undoImportPreview({ batchId: b.batchId }, { authData: w.owner });
    expect(again).toEqual(p);
  });

  it("the undo removes the free session, keeps the marked one, and happens once", async () => {
    const b = await load("u2");
    await mark(b.tag, w.u10.athletes[0]!);
    const done = await attendance.undoImport(
      { idempotencyKey: idem(), batchId: b.batchId, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 1, kept: 1 });
    const left = await scheduling.importedSessions(
      { externalIds: [`${b.tag}-1`, `${b.tag}-2`] },
      { authData: w.owner },
    );
    expect(left.sessions.map((s) => s.eventId)).toEqual([b.first]);
    expect(
      await outcome(
        attendance.undoImport(
          { idempotencyKey: idem(), batchId: b.batchId, confirm: true },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "attendance_import_not_undoable"]);
  });

  it("a repeat with the same key answers the same", async () => {
    const b = await load("u3");
    const key = idem();
    const first = await attendance.undoImport(
      { idempotencyKey: key, batchId: b.batchId, confirm: true },
      { authData: w.owner },
    );
    expect(
      await attendance.undoImport(
        { idempotencyKey: key, batchId: b.batchId, confirm: true },
        { authData: w.owner },
      ),
    ).toEqual(first);
  });

  it("needs the person's confirmation: nothing is removed without it", async () => {
    const b = await load("u4");
    expect(
      await outcome(
        attendance.undoImport(
          { idempotencyKey: idem(), batchId: b.batchId, confirm: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["invalid_argument", "attendance_undo_confirmation_needed"]);
    const left = await scheduling.importedSessions(
      { externalIds: [`${b.tag}-1`, `${b.tag}-2`] },
      { authData: w.owner },
    );
    expect(left.sessions).toHaveLength(2);
  });

  it("only an owner or admin may preview or undo, and another academy sees no such import", async () => {
    const b = await load("u5");
    expect(
      (
        await outcome(attendance.undoImportPreview({ batchId: b.batchId }, { authData: w.coach }))
      )[1],
    ).toBe("attendance_import_owner_or_admin_only");
    const other = await opsWorld("attundo2");
    expect(
      (
        await outcome(
          attendance.undoImportPreview({ batchId: b.batchId }, { authData: other.owner }),
        )
      )[1],
    ).toBe("scheduling_import_not_found");
  });
});

describe("undo of an attendance history import, the marks (MS-1e)", () => {
  const marksOf = (tag: string, athletes: string[]) =>
    attendance.importAttendanceHistory(
      {
        idempotencyKey: idem(),
        dryRun: false,
        csv: [
          "external_id,athlete,status,note",
          ...athletes.map((a) => `${tag}-1,${a},present,`),
        ].join("\n"),
      },
      { authData: w.owner },
    );

  it("a run is recorded; the preview lists what goes and the undo removes the marks, once", async () => {
    const b = await load("m1");
    const [p, q] = w.u10.athletes;
    const run = await marksOf(b.tag, [p!, q!]);
    expect(run.batchId).toMatch(/^imb_/);
    const prev = await attendance.undoMarksPreview(
      { batchId: run.batchId! },
      { authData: w.owner },
    );
    expect(prev).toMatchObject({ undoable: true, willRemove: 2, willKeep: 0 });
    const done = await attendance.undoMarks(
      { idempotencyKey: idem(), batchId: run.batchId!, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 2, kept: 0 });
    const sheet = await attendance.attendance({ eventId: b.first }, { authData: w.owner });
    expect(sheet.marks.filter((m) => m.status === "present")).toEqual([]);
    expect(
      await outcome(
        attendance.undoMarks(
          { idempotencyKey: idem(), batchId: run.batchId!, confirm: true },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "attendance_import_not_undoable"]);
  });

  it("needs the confirmation, and a dry run or a re-run records nothing", async () => {
    const b = await load("m2");
    const [p] = w.u10.athletes;
    const run = await marksOf(b.tag, [p!]);
    expect(
      await outcome(
        attendance.undoMarks(
          { idempotencyKey: idem(), batchId: run.batchId!, confirm: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["invalid_argument", "attendance_undo_confirmation_needed"]);
    const again = await marksOf(b.tag, [p!]);
    expect([again.written, again.batchId]).toEqual([0, null]);
  });

  it("only an owner or admin may, and another academy sees no such import", async () => {
    const b = await load("m3");
    const run = await marksOf(b.tag, [w.u10.athletes[0]!]);
    expect(
      (
        await outcome(attendance.undoMarksPreview({ batchId: run.batchId! }, { authData: w.coach }))
      )[1],
    ).toBe("attendance_import_owner_or_admin_only");
    const other = await opsWorld("attundo3");
    expect(
      (
        await outcome(
          attendance.undoMarksPreview({ batchId: run.batchId! }, { authData: other.owner }),
        )
      )[1],
    ).toBe("attendance_import_not_found");
  });
});

describe("the usage check of an athlete import's undo (ACA-688)", () => {
  it("names an athlete marked since the time, not before it or for anyone but an owner or admin", async () => {
    const b = await load("u9");
    const before = new Date().toISOString();
    const [marked, other] = [w.u10.athletes[0]!, w.u10.athletes[1]!];
    await mark(b.tag, marked);
    const r = await attendance.athletesMarkedSince(
      { athleteIds: [marked, other], since: before },
      { authData: w.owner },
    );
    expect(r.athleteIds).toContain(marked);
    expect(r.athleteIds).not.toContain(other);
    const later = await attendance.athletesMarkedSince(
      { athleteIds: [marked], since: new Date(Date.now() + 60_000).toISOString() },
      { authData: w.owner },
    );
    expect(later.athleteIds).toEqual([]);
    expect(
      (
        await outcome(
          attendance.athletesMarkedSince(
            { athleteIds: [marked], since: before },
            { authData: w.coach },
          ),
        )
      )[1],
    ).toBe("attendance_import_owner_or_admin_only");
  });
});
