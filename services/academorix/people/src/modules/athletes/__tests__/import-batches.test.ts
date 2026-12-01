import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, people, scheduling } from "~encore/clients";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { EnrollmentRow, ImportBatchRow } from "../../../database/entities/entities";
import { recordImportedAthletes } from "../actions/import-record";
import { getOrm } from "../../../database/orm";
import { buildTestWorld, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * Undo for an athlete import (row MS-1e / ACA-688): the run is recorded as it goes, only an owner or admin over every athlete of the
 * run may preview or undo it, the undo needs the confirmation, and what it does is ARCHIVE the athletes the run created (never
 * delete; a row the import only matched is never in the batch). An athlete someone worked on since the import (attendance, a team
 * place) stays; the preview counts the team places the archive ends; an undo sets the run key free.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

const letters = (n: number) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
    "",
  );

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("imu");
});

async function runImport(team = "U10 Boys") {
  const sfx = letters(6);
  const csv = [
    "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
    `Rami,Undo${sfx},2017-06-01,male,Dina,dina.${sfx}@example.com,${team},`,
    `Lara,Undo${sfx},2017-05-05,female,Ruba,ruba.${sfx}@example.com,${team},`,
  ].join("\n");
  const done = await people.importAthletes(
    { idempotencyKey: idem(), csv, dryRun: false },
    { authData: W.frontDesk },
  );
  expect(done.created).toHaveLength(2);
  const [first, second] = done.created;
  if (!first || !second) throw new Error("the import created two athletes");
  const batches = await people.listAthleteImports({ authData: W.owner });
  const batch = batches.items[0];
  if (!batch) throw new Error("the import recorded its batch");
  return { sfx, created: done.created, first, second, batch };
}

describe("undo an athlete import", () => {
  it("records the run with the athletes it created and nothing else", async () => {
    const { created, batch } = await runImport();
    expect(batch).toMatchObject({
      kind: "athletes",
      status: "done",
      count: 2,
      stillActive: 2,
      undoneAt: null,
    });
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({
      undoable: true,
      willArchive: 2,
      alreadyArchived: 0,
      inUse: 0,
      // Both were placed on U10 Boys by the import: the archive ends those two places.
      placementsEnding: 2,
    });
    expect(preview.limits).toMatch(/archived, not deleted/);
    expect(preview.limits).toMatch(/team places stay ended/);
    expect(created).toHaveLength(2);
  });

  it("is for an owner or admin only", async () => {
    const { batch } = await runImport();
    for (const who of [W.frontDesk, W.coach, W.branchManager]) {
      expect(await code(people.listAthleteImports({ authData: who }))).toBe("permission_denied");
      expect(
        await code(people.undoAthleteImportPreview({ batchId: batch.id }, { authData: who })),
      ).toBe("permission_denied");
      expect(
        await code(
          people.undoAthleteImport(
            { idempotencyKey: idem(), batchId: batch.id, confirm: true },
            { authData: who },
          ),
        ),
      ).toBe("permission_denied");
    }
  });

  it("refuses an admin whose grant does not cover every athlete of the run", async () => {
    const { first, second, batch } = await runImport();
    // U10 Boys sits in branch 1: an admin of branch 2 manages none of these athletes.
    const outside = authAs({
      tenantID: W.tenantId,
      grants: [grant("admin", W.branch2.path)],
      name: "Basma Branch Admin",
    });
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: outside },
    );
    expect(preview).toMatchObject({ undoable: false, willArchive: 0 });
    expect(preview.reason).toMatch(/outside the part of the academy you manage/);
    expect(
      await code(
        people.undoAthleteImport(
          { idempotencyKey: idem(), batchId: batch.id, confirm: true },
          { authData: outside },
        ),
      ),
    ).toBe("failed_precondition");
    for (const id of [first, second]) {
      const d = await people.getAthlete({ id }, { authData: W.owner });
      expect(d.athlete.status).not.toBe("archived");
    }
    // An admin of branch 1 manages them all and may undo.
    const inside = authAs({
      tenantID: W.tenantId,
      grants: [grant("admin", W.branch.path)],
      name: "Bilal Branch Admin",
    });
    const out = await people.undoAthleteImport(
      { idempotencyKey: idem(), batchId: batch.id, confirm: true },
      { authData: inside },
    );
    expect(out).toEqual({ archived: 2, kept: 0, inUse: 0 });
  });

  it("needs the confirmation, then archives the created athletes once", async () => {
    const { created, batch } = await runImport();
    expect(
      await code(
        people.undoAthleteImport(
          { idempotencyKey: idem(), batchId: batch.id, confirm: false },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const out = await people.undoAthleteImport(
      { idempotencyKey: idem(), batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    expect(out).toEqual({ archived: 2, kept: 0, inUse: 0 });
    for (const id of created) {
      const d = await people.getAthlete({ id }, { authData: W.owner });
      expect(d.athlete.status).toBe("archived");
      expect(d.lastStatusChange).toMatchObject({ action: "archive", reason: "Import undone" });
    }
    const listed = (await people.listAthleteImports({ authData: W.owner })).items.find(
      (b) => b.id === batch.id,
    );
    expect(listed).toMatchObject({ status: "undone", stillActive: 0 });
    expect(listed?.undoneAt).not.toBeNull();
    expect(
      await code(
        people.undoAthleteImport(
          { idempotencyKey: idem(), batchId: batch.id, confirm: true },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the same key answers the same undo once", async () => {
    const { batch } = await runImport();
    const key = idem();
    const once = await people.undoAthleteImport(
      { idempotencyKey: key, batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    const again = await people.undoAthleteImport(
      { idempotencyKey: key, batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    expect(again).toEqual(once);
  });

  it("leaves out an athlete archived since, and another academy's batch is not found", async () => {
    const { first, batch } = await runImport();
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [first], reason: "Left already" },
      { authData: W.owner },
    );
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({ willArchive: 1, alreadyArchived: 1, placementsEnding: 1 });
    // A well-formed id no run has is not found; a malformed one is refused before any query (services/platform/service-kit/errors.ts).
    expect(
      await code(
        people.undoAthleteImportPreview(
          { batchId: newPublicId("importBatch") },
          { authData: W.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(people.undoAthleteImportPreview({ batchId: "imb_nope" }, { authData: W.owner })),
    ).toBe("invalid_argument");
    const other = await buildTestWorld("imv");
    expect(
      await code(people.undoAthleteImportPreview({ batchId: batch.id }, { authData: other.owner })),
    ).toBe("not_found");
  });

  it("keeps an athlete with attendance since the import (the usage check)", async () => {
    const { first, batch, sfx } = await runImport();
    // Scheduling and attendance know U10 Boys and the child on its roster (tenancy's team-changed and people's
    // enrollment feed do this in production; this world syncs teams into people only).
    await scheduling.syncTeam(
      {
        teamId: W.teams.u10.id,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        branchScopeId: W.branch.id,
        branchName: "Downtown",
      },
      { authData: W.owner },
    );
    await scheduling.syncRoster(
      {
        teamId: W.teams.u10.id,
        members: [
          {
            athleteId: first,
            firstName: "Rami",
            lastName: `Undo${sfx}`,
            dateOfBirth: "2017-06-01",
          },
        ],
      },
      { authData: W.owner },
    );
    const day = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    await scheduling.importSessionHistory(
      {
        idempotencyKey: idem(),
        dryRun: false,
        csv: [
          "external_id,team,title,start,duration_minutes,status",
          `imu-${sfx},U10 Boys,Old training,${day} 17:00,60,`,
        ].join("\n"),
      },
      { authData: W.owner },
    );
    await attendance.importAttendanceHistory(
      {
        idempotencyKey: idem(),
        dryRun: false,
        csv: ["external_id,athlete,status,note", `imu-${sfx},${first},present,`].join("\n"),
      },
      { authData: W.owner },
    );
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({ undoable: true, willArchive: 1, inUse: 1 });
    const out = await people.undoAthleteImport(
      { idempotencyKey: idem(), batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    expect(out).toEqual({ archived: 1, kept: 0, inUse: 1 });
    const stays = await people.getAthlete({ id: first }, { authData: W.owner });
    expect(stays.athlete.status).not.toBe("archived");
  });

  it("keeps an athlete whose team place a person changed after the import", async () => {
    const { first, second, batch } = await runImport();
    // A coach moved the first child's place a day after the import (a later change on the place the import wrote).
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      const place = await em.findOneOrFail(
        EnrollmentRow,
        { athleteId: first },
        { filters: { scope: false } },
      );
      place.updatedAt = new Date(place.createdAt.getTime() + 86_400_000);
      await em.flush();
    });
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({
      undoable: true,
      willArchive: 1,
      inUse: 1,
      placementsEnding: 1,
    });
    const out = await people.undoAthleteImport(
      { idempotencyKey: idem(), batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    expect(out).toEqual({ archived: 1, kept: 0, inUse: 1 });
    expect((await people.getAthlete({ id: first }, { authData: W.owner })).athlete.status).not.toBe(
      "archived",
    );
    expect((await people.getAthlete({ id: second }, { authData: W.owner })).athlete.status).toBe(
      "archived",
    );
  });

  it("sets the run key free, so a resumed import after an undo starts a batch of its own", async () => {
    const { first, batch } = await runImport();
    const orm = await getOrm();
    const runKey = await withTenant(orm, { tenantID: W.tenantId }, async (em) => {
      const row = await em.findOneOrFail(ImportBatchRow, { id: batch.id });
      return row.runKey;
    });
    await people.undoAthleteImport(
      { idempotencyKey: idem(), batchId: batch.id, confirm: true },
      { authData: W.owner },
    );
    // The same run resumes and records one more athlete under its old key.
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      recordImportedAthletes(em, W.tenantId, W.owner.userID, runKey, [first]),
    );
    const items = (await people.listAthleteImports({ authData: W.owner })).items;
    const undone = items.find((b) => b.id === batch.id);
    const fresh = items.find((b) => b.id !== batch.id && b.status === "done" && b.count === 1);
    expect(undone).toMatchObject({ status: "undone", count: 2 });
    expect(fresh).toBeDefined();
  });
});
