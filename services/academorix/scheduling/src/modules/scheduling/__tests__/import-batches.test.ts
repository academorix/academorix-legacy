import { errorCodeOf } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { ImportBatchRow } from "../../../database/entities/entities";
import { getOrm } from "../../../../../messaging/src/database/orm";
import { dayFromNow, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * Row MS-1e, scheduling's half: a session-history run is recorded, and the internal removal takes out only the sessions that are in
 * the batch's own created ids (whatever the caller sent), that nothing hangs on and that nobody worked on since the import, once,
 * for an owner or admin over every session of the run. Attendance decides which sessions may go (history-undo.test.ts in
 * attendance covers the whole undo).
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
  const [first, second] = r.created;
  if (!r.batchId || !first || !second) throw new Error("the import created two sessions");
  return { batchId: r.batchId, created: r.created, first, second };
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
    const batch = await scheduling.importBatch({ batchId: r.batchId }, { authData: w.owner });
    expect(batch).toMatchObject({ kind: "session_history", status: "done", created: 2 });
    expect(batch.sessions.map((s) => s.id).sort()).toEqual([...r.created].sort());
    // Untouched since the import, and the owner manages them all.
    expect(batch.sessions.every((s) => s.manageable && s.usedBy.length === 0)).toBe(true);
    const again = await scheduling.importSessionHistory(
      {
        idempotencyKey: idem(),
        dryRun: false,
        csv: [
          "external_id,team,title,start,duration_minutes,status",
          `b1-1,U10 Boys,Old training 1,${dayFromNow(-9)} 17:00,60,`,
          `b1-2,U10 Boys,Old training 2,${dayFromNow(-10)} 17:00,60,`,
        ].join("\n"),
      },
      { authData: w.owner },
    );
    expect([again.created.length, again.batchId]).toEqual([0, null]);
  });

  it("removes only sessions in the batch, whatever was sent, and only once", async () => {
    const mine = await load("b2");
    const other = await load("b3");
    const out = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [mine.first, other.first] },
      { authData: w.owner },
    );
    expect(out).toEqual({ removed: 1, kept: 1, removedIds: [mine.first] });
    const left = await scheduling.importedSessions(
      { externalIds: ["b2-1", "b2-2", "b3-1", "b3-2"] },
      { authData: w.owner },
    );
    expect(left.sessions.map((s) => s.externalId).sort()).toEqual(["b2-2", "b3-1", "b3-2"]);
    expect(
      await outcome(
        scheduling.removeImportedSessions(
          { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [mine.second] },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "scheduling_import_not_undoable"]);
  });

  it("keeps a session a person worked on since the import, and says why", async () => {
    const mine = await load("b6");
    // A coach attached the plan that was used to the first session (Studio's attach; it moves no version).
    await scheduling.setSessionStudio(
      { eventId: mine.first, kind: "plan", id: "pln_used" },
      { authData: w.owner },
    );
    const batch = await scheduling.importBatch({ batchId: mine.batchId }, { authData: w.owner });
    const worked = batch.sessions.find((s) => s.id === mine.first);
    expect(worked?.usedBy).toEqual(["a session plan attached"]);
    // Even when it is sent for removal, scheduling keeps it under its lock.
    const out = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [mine.first, mine.second] },
      { authData: w.owner },
    );
    expect(out).toEqual({ removed: 1, kept: 1, removedIds: [mine.second] });
    const left = await scheduling.importedSessions(
      { externalIds: ["b6-1", "b6-2"] },
      { authData: w.owner },
    );
    expect(left.sessions.map((s) => s.externalId)).toEqual(["b6-1"]);
  });

  it("only an owner or admin reads or removes, and another academy sees no such batch", async () => {
    const r = await load("b4");
    expect(
      (await outcome(scheduling.importBatch({ batchId: r.batchId }, { authData: w.coach })))[1],
    ).toBe("scheduling_history_owner_or_admin_only");
    const other = await opsWorld("imbatch2");
    expect(
      (await outcome(scheduling.importBatch({ batchId: r.batchId }, { authData: other.owner })))[1],
    ).toBe("scheduling_import_not_found");
  });

  it("an admin whose grant does not cover the run's sessions removes nothing", async () => {
    const r = await load("b7");
    // An admin of U12 only: the U10 sessions are outside the part of the academy they manage.
    const outside = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.u12.path)],
      name: "Ula Team Admin",
    });
    const batch = await scheduling.importBatch({ batchId: r.batchId }, { authData: outside });
    expect(batch.sessions.every((s) => !s.manageable)).toBe(true);
    expect(
      await outcome(
        scheduling.removeImportedSessions(
          { idempotencyKey: idem(), batchId: r.batchId, eventIds: [r.first, r.second] },
          { authData: outside },
        ),
      ),
    ).toEqual(["permission_denied", "scheduling_import_outside_your_scope"]);
    const left = await scheduling.importedSessions(
      { externalIds: ["b7-1", "b7-2"] },
      { authData: w.owner },
    );
    expect(left.sessions).toHaveLength(2);
    const stillOpen = await scheduling.importBatch({ batchId: r.batchId }, { authData: w.owner });
    expect(stillOpen.status).toBe("done");
  });

  it("a retry after a failed publish sends from the stored list instead of being refused, then it is final", async () => {
    const mine = await load("b5");
    const first = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [mine.first] },
      { authData: w.owner },
    );
    expect(first).toEqual({ removed: 1, kept: 1, removedIds: [mine.first] });
    // Pretend the events and the audit line never went out: the batch is undone but not published.
    await withTenant(await getOrm(), w.owner, async (em) => {
      const row = await em.findOneOrFail(ImportBatchRow, { id: mine.batchId });
      row.publishedAt = null;
      await em.flush();
    });
    const retry = await scheduling.removeImportedSessions(
      { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [] },
      { authData: w.owner },
    );
    expect(retry).toEqual({ removed: 1, kept: 1, removedIds: [mine.first] });
    expect(
      await outcome(
        scheduling.removeImportedSessions(
          { idempotencyKey: idem(), batchId: mine.batchId, eventIds: [] },
          { authData: w.owner },
        ),
      ),
    ).toEqual(["failed_precondition", "scheduling_import_not_undoable"]);
  });
});
