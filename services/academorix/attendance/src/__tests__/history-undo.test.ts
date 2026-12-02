import { errorCodeOf } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../platform/service-kit/testing";
import { dayFromNow, opsWorld, type OpsWorld } from "../../../scheduling/src/__tests__/test-world";
import { MarkRow, RegisterRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Row MS-1e: undo for a session-history import. Attendance previews and runs it; scheduling holds the batch and removes the
 * sessions. Only the sessions the import created and nothing depends on go: a session with attendance marks, or one a person worked
 * on since the import, stays with the reason; the empty register of a removed session goes with it. An import is undone once, only
 * by an owner or admin over every row of it, and only after the person confirms.
 */

let w: OpsWorld;

const outcome = async (p: Promise<unknown>): Promise<[string, string]> => {
  try {
    await p;
    return ["ok", ""];
  } catch (e) {
    if (e instanceof APIError) return [e.code, errorCodeOf(e.details) ?? ""];
    return [String(e), ""];
  }
};

/** The world's first two U10 athletes. */
function twoAthletes(): [string, string] {
  const [p, q] = w.u10.athletes;
  if (!p || !q) throw new Error("the world has two U10 athletes");
  return [p, q];
}

/** An admin whose only grant is U12: every U10 row is outside the part of the academy they manage. */
const u12Admin = () =>
  authAs({ tenantID: w.tenantId, grants: [grant("admin", w.u12.path)], name: "Ula Team Admin" });

/** Loads two history sessions and answers the run's batch and session ids. */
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
  const id = (x: string) => {
    const s = sessions.sessions.find((v) => v.externalId === `${tag}-${x}`);
    if (!s) throw new Error(`session ${tag}-${x} was not loaded`);
    return s.eventId;
  };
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
    await mark(b.tag, twoAthletes()[0]);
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
    await mark(b.tag, twoAthletes()[0]);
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

  it("keeps a session a person worked on since the import, with the reason", async () => {
    const b = await load("u6");
    await scheduling.setSessionStudio(
      { eventId: b.second, kind: "lineup", id: "lin_used" },
      { authData: w.owner },
    );
    const p = await attendance.undoImportPreview({ batchId: b.batchId }, { authData: w.owner });
    expect(p).toMatchObject({ undoable: true, willRemove: 1, willKeep: 1 });
    expect(p.kept).toEqual([{ sessionId: b.second, reasons: ["In use: a lineup attached"] }]);
    const done = await attendance.undoImport(
      { idempotencyKey: idem(), batchId: b.batchId, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 1, kept: 1 });
    const left = await scheduling.importedSessions(
      { externalIds: [`${b.tag}-1`, `${b.tag}-2`] },
      { authData: w.owner },
    );
    expect(left.sessions.map((s) => s.eventId)).toEqual([b.second]);
  });

  it("the empty register a coach opened on a removed session goes with it", async () => {
    const b = await load("u7");
    // A coach opened the second session before the undo: a draft register with no marks.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const now = new Date();
      em.create(RegisterRow, {
        eventId: b.second,
        tenantId: w.tenantId,
        scopeId: toPublicId("scope", fromPublicId("team", w.u10.id)),
        scopePath: w.u10.path,
        teamId: w.u10.id,
        state: "draft",
        submittedBy: null,
        submittedAt: null,
        confirmedBy: null,
        confirmedAt: null,
        version: 0,
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
    });
    const done = await attendance.undoImport(
      { idempotencyKey: idem(), batchId: b.batchId, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 2, kept: 0 });
    const registers = await withTenant(await getOrm(), w.owner, (em) =>
      em.count(
        RegisterRow,
        { eventId: { $in: [b.first, b.second] } },
        { filters: { scope: false } },
      ),
    );
    expect(registers).toBe(0);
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

  it("an admin whose grant does not cover the run's sessions cannot undo it, and nothing is removed", async () => {
    const b = await load("u8");
    const p = await attendance.undoImportPreview({ batchId: b.batchId }, { authData: u12Admin() });
    expect(p).toMatchObject({ undoable: false, willRemove: 0, kept: [] });
    expect(p.reason).toMatch(/outside the part of the academy you manage/);
    expect(
      await outcome(
        attendance.undoImport(
          { idempotencyKey: idem(), batchId: b.batchId, confirm: true },
          { authData: u12Admin() },
        ),
      ),
    ).toEqual(["failed_precondition", "attendance_import_not_undoable"]);
    const left = await scheduling.importedSessions(
      { externalIds: [`${b.tag}-1`, `${b.tag}-2`] },
      { authData: w.owner },
    );
    expect(left.sessions).toHaveLength(2);
  });
});

describe("undo of an attendance history import, the marks (MS-1e)", () => {
  const marksOf = async (tag: string, athletes: string[]) => {
    const run = await attendance.importAttendanceHistory(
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
    return run;
  };

  const batchOf = (run: { batchId: string | null }): string => {
    if (!run.batchId) throw new Error("the marks run recorded no batch");
    return run.batchId;
  };

  it("a run is recorded; the preview lists what goes and the undo removes the marks, once", async () => {
    const b = await load("m1");
    const run = await marksOf(b.tag, twoAthletes());
    const batchId = batchOf(run);
    expect(batchId).toMatch(/^imb_/);
    const prev = await attendance.undoMarksPreview({ batchId }, { authData: w.owner });
    expect(prev).toMatchObject({ undoable: true, willRemove: 2, willKeep: 0 });
    const done = await attendance.undoMarks(
      { idempotencyKey: idem(), batchId, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 2, kept: 0 });
    const sheet = await attendance.attendance({ eventId: b.first }, { authData: w.owner });
    expect(sheet.marks.filter((m) => m.status === "present")).toEqual([]);
    expect(
      await outcome(
        attendance.undoMarks(
          { idempotencyKey: idem(), batchId, confirm: true },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "attendance_import_not_undoable"]);
  });

  it("a mark corrected since the import stays, with the reason", async () => {
    const b = await load("m4");
    const [p, q] = twoAthletes();
    const batchId = batchOf(await marksOf(b.tag, [p, q]));
    // A head coach corrected the first mark after the import (its revision moved and its status changed).
    await withTenant(await getOrm(), w.owner, async (em) => {
      const m = await em.findOneOrFail(
        MarkRow,
        { eventId: b.first, athleteId: p },
        { filters: { scope: false } },
      );
      m.status = "absent";
      m.revision = 1;
      await em.flush();
    });
    const prev = await attendance.undoMarksPreview({ batchId }, { authData: w.owner });
    expect(prev).toMatchObject({ undoable: true, willRemove: 1, willKeep: 1 });
    expect(prev.kept).toEqual([
      { sessionId: b.first, athleteId: p, reasons: ["In use: a correction made after the import"] },
    ]);
    const done = await attendance.undoMarks(
      { idempotencyKey: idem(), batchId, confirm: true },
      { authData: w.owner },
    );
    expect(done).toEqual({ removed: 1, kept: 1 });
    const left = await withTenant(await getOrm(), w.owner, (em) =>
      em.find(MarkRow, { eventId: b.first }, { filters: { scope: false } }),
    );
    expect(left.map((m) => [m.athleteId, m.status])).toEqual([[p, "absent"]]);
  });

  it("needs the confirmation, and a dry run or a re-run records nothing", async () => {
    const b = await load("m2");
    const [p] = twoAthletes();
    const batchId = batchOf(await marksOf(b.tag, [p]));
    expect(
      await outcome(
        attendance.undoMarks(
          { idempotencyKey: idem(), batchId, confirm: false },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["invalid_argument", "attendance_undo_confirmation_needed"]);
    const again = await marksOf(b.tag, [p]);
    expect([again.written, again.batchId]).toEqual([0, null]);
  });

  it("only an owner or admin over every mark may, and another academy sees no such import", async () => {
    const b = await load("m3");
    const batchId = batchOf(await marksOf(b.tag, [twoAthletes()[0]]));
    expect(
      (await outcome(attendance.undoMarksPreview({ batchId }, { authData: w.coach })))[1],
    ).toBe("attendance_import_owner_or_admin_only");
    const outside = await attendance.undoMarksPreview({ batchId }, { authData: u12Admin() });
    expect(outside).toMatchObject({ undoable: false, willRemove: 0 });
    expect(outside.reason).toMatch(/outside the part of the academy you manage/);
    expect(
      await outcome(
        attendance.undoMarks(
          { idempotencyKey: idem(), batchId, confirm: true },
          { authData: u12Admin() },
        ),
      ),
    ).toEqual(["failed_precondition", "attendance_import_not_undoable"]);
    const other = await opsWorld("attundo3");
    expect(
      (await outcome(attendance.undoMarksPreview({ batchId }, { authData: other.owner })))[1],
    ).toBe("attendance_import_not_found");
  });
});

describe("the usage check of an athlete import's undo (ACA-688)", () => {
  it("names an athlete marked since the time, not before it or for anyone but an owner or admin", async () => {
    const b = await load("u9");
    const before = new Date().toISOString();
    const [marked, other] = twoAthletes();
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
