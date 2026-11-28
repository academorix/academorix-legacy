import { errorCodeOf } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { ImportBatchRow } from "./entities";
import { getOrm } from "./orm";
import { dayFromNow, opsWorld, type OpsWorld } from "./test-world";

/*
 * Row MS-1e, scheduling's half: a session-history run is recorded, and the internal removal takes out only the sessions that are in
 * the batch's own created ids (whatever the caller sent), once, for an owner or admin. Attendance decides which sessions may go
 * (history-undo.test.ts in attendance covers the whole undo).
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

const load = async (tag: string, rows = 2) => {
  const r = await scheduling.importSessionHistory(
    {
      idempotencyKey: idem(),
      dryRun: false,
      csv: [
        "external_id,team,title,start,duration_minutes,status",
        ...Array.from(
          { length: rows },
          (_, i) =>
            `${tag}-${i + 1},U10 Boys,Old training ${i + 1},${dayFromNow(-9 - i)} 17:00,60,`,
        ),
      ].join("\n"),
    },
    { authData: w.owner },
  );
  return r;
};

beforeAll(async () => {
  w = await opsWorld("imbatch");
});

describe("import batches (MS-1e)", () => {
  it("a run is recorded with the ids it created; a dry run and a re-run record nothing", async () => {
    const dry = await scheduling.importSessionHistory(
      {
        idempotencyKey: idem(),
        dryRun: true,
        csv: `external_id,team,title,start\nb0-1,U10 Boys,Old,${dayFromNow(-5)} 17:00`,
      },
      { authData: w.owner },
    );
    expect(dry.batchId).toBeNull();
    const r = await load("b1");
    expect(r.batchId).toMatch(/^imb_/);
    const batch = await scheduling.importBatch({ batchId: r.batchId! }, { authData: w.owner });
    expect(batch).toMatchObject({ kind: "session_history", status: "done" });
    expect([...batch.createdIds].sort()).toEqual([...r.created].sort());
    const again = await load("b1");
    expect([again.created.length, again.batchId]).toEqual([0, null]);
  });

  it("removes only sessions in the batch, whatever was sent, and only once", async () => {
    const mine = await load("b2");
    const other = await load("b3");
    const out = await scheduling.removeImportedSessions(
      {
        idempotencyKey: idem(),
        batchId: mine.batchId!,
        eventIds: [mine.created[0]!, other.created[0]!],
      },
      { authData: w.owner },
    );
    expect(out).toEqual({ removed: 1, kept: 1 });
    const left = await scheduling.importedSessions(
      { externalIds: ["b2-1", "b2-2", "b3-1", "b3-2"] },
      { authData: w.owner },
    );
    expect(left.sessions.map((s) => s.externalId).sort()).toEqual(["b2-2", "b3-1", "b3-2"]);
    expect(
      await outcome(
        scheduling.removeImportedSessions(
          { idempotencyKey: idem(), batchId: mine.batchId!, eventIds: [mine.created[1]!] },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "scheduling_import_not_undoable"]);
  });

  it("only an owner or admin reads or removes, and another academy sees no such batch", async () => {
    const r = await load("b4");
    expect(
      (await outcome(scheduling.importBatch({ batchId: r.batchId! }, { authData: w.coach })))[1],
    ).toBe("scheduling_history_owner_or_admin_only");
    const other = await opsWorld("imbatch2");
    expect(
      (
        await outcome(scheduling.importBatch({ batchId: r.batchId! }, { authData: other.owner }))
      )[1],
    ).toBe("scheduling_import_not_found");
  });

  it("a retry after a failed publish sends from the stored list instead of being refused, then it is final", async () => {
    const mine = await load("b5");
    const first = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId!, eventIds: [mine.created[0]!] },
      { authData: w.owner },
    );
    expect(first).toEqual({ removed: 1, kept: 1 });
    // Pretend the events and the audit line never went out: the batch is undone but not published.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const row = await em.findOneOrFail(ImportBatchRow, { id: mine.batchId as never });
      row.publishedAt = null;
      await em.flush();
    });
    const retry = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId!, eventIds: [] },
      { authData: w.owner },
    );
    expect(retry).toEqual({ removed: 1, kept: 1 });
    expect(
      await outcome(
        scheduling.removeImportedSessions(
          { idempotencyKey: idem(), batchId: mine.batchId!, eventIds: [] },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "scheduling_import_not_undoable"]);
  });
});
