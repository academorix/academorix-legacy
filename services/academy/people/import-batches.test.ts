import { beforeAll, describe, expect, it } from "vitest";
import { attendance, people, scheduling } from "~encore/clients";

import { buildTestWorld, idem, type TestWorld } from "./testing";

/*
 * Undo for an athlete import (row MS-1e / ACA-688): the run is recorded as it goes, only an owner or admin may preview or undo it,
 * the undo needs the confirmation, and what it does is ARCHIVE the athletes the run created (never delete; a row the import only
 * matched is never in the batch).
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

async function runImport() {
  const sfx = letters(6);
  const csv = [
    "first_name,last_name,date_of_birth,gender,guardian_first_name,guardian_email,team,jersey",
    `Rami,Undo${sfx},2017-06-01,male,Dina,dina.${sfx}@example.com,U10 Boys,`,
    `Lara,Undo${sfx},2017-05-05,female,Ruba,ruba.${sfx}@example.com,U10 Boys,`,
  ].join("\n");
  const done = await people.importAthletes(
    { idempotencyKey: idem(), csv, dryRun: false },
    { authData: W.frontDesk },
  );
  expect(done.created).toHaveLength(2);
  const batches = await people.listAthleteImports({ authData: W.owner });
  return { sfx, created: done.created, batch: batches.items[0]! };
}

describe("undo an athlete import", () => {
  it("records the run with the athletes it created and nothing else", async () => {
    const { created, batch } = await runImport();
    expect(batch).toMatchObject({ kind: "athletes", status: "done", count: 2 });
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({
      undoable: true,
      willArchive: 2,
      alreadyArchived: 0,
      inUse: 0,
    });
    expect(preview.limits).toMatch(/archived, not deleted/);
    expect(created).toHaveLength(2);
  });

  it("is for an owner or admin only", async () => {
    const { batch } = await runImport();
    for (const who of [W.frontDesk, W.coach]) {
      expect(await code(people.listAthleteImports({ authData: who }))).toBe("permission_denied");
      expect(
        await code(people.undoAthleteImportPreview({ batchId: batch.id }, { authData: who })),
      ).toBe("permission_denied");
    }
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
    expect(
      await code(
        people.undoAthleteImport(
          { idempotencyKey: idem(), batchId: batch.id, confirm: true },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("leaves out an athlete archived since, and another academy's batch is not found", async () => {
    const { created, batch } = await runImport();
    await people.archiveAthletes(
      { idempotencyKey: idem(), ids: [created[0]!], reason: "Left already" },
      { authData: W.owner },
    );
    const preview = await people.undoAthleteImportPreview(
      { batchId: batch.id },
      { authData: W.owner },
    );
    expect(preview).toMatchObject({ willArchive: 1, alreadyArchived: 1 });
    expect(
      await code(people.undoAthleteImportPreview({ batchId: "imb_nope" }, { authData: W.owner })),
    ).toBe("not_found");
  });

  it("keeps an athlete with attendance since the import (the usage check)", async () => {
    const { created, batch, sfx } = await runImport();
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
        csv: ["external_id,athlete,status,note", `imu-${sfx},${created[0]},present,`].join("\n"),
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
    const stays = await people.getAthlete({ id: created[0]! }, { authData: W.owner });
    expect(stays.athlete.status).not.toBe("archived");
  });
});
