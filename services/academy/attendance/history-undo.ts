import { planUndo, type UndoPlan } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { scheduling, settings } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { isOwnerOrAdmin } from "../../lib/relations";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { ImportBatchRow, MarkRow, RegisterRow } from "./entities";
import { attendanceHistoryUndone } from "./events";
import { getOrm } from "./orm";
import { DEFAULT_IMPORT_UNDO_DAYS, MAX_IMPORT_UNDO_DAYS } from "./settings-definitions";

/*
 * Undo for a session-history import (row MS-1e): the preview and the confirmed undo. Attendance runs it, not scheduling, because
 * attendance knows which imported sessions already have marks and already calls scheduling (so the dependency keeps its
 * direction). Only an owner or admin, the people who may load the history, can preview or undo.
 *
 * What goes is decided by the pure rule `planUndo` (@academorix/domain): only sessions the import CREATED are candidates, a
 * session that has attendance marks stays (with the reason, so work done after the import is never taken away), a batch already
 * undone or older than 14 days is refused. Scheduling removes exactly the sessions sent that are also in the batch's own created
 * ids, whatever this caller sent. Nothing is deleted without `confirm: true` after the preview.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";
/** Sessions per marks lookup, so one query never carries an unbounded list. */
const CHUNK = 500;
/** Kept sessions listed in an answer; the count is always the full count. */
const LIST_CAP = 200;

function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("attendance_import_owner_or_admin_only", ONLY_OWNER);
  return a;
}

export interface KeptSessionWire {
  sessionId: string;
  reasons: string[];
}

export interface UndoPreviewWire {
  batchId: string;
  /** false when the import cannot be undone at all (already undone, too old): `reason` says why. */
  undoable: boolean;
  reason: string | null;
  /** Sessions an undo would remove. */
  willRemove: number;
  /** Sessions that stay, and why (the first 200). */
  willKeep: number;
  kept: KeptSessionWire[];
  /** What the check does NOT cover, so the person reads it before confirming (design note in the ticket). */
  limits: string;
}

/** How long after an import it can be undone: the academy's setting (default 14, never more than the ceiling). */
async function undoWindowDays(tenantId: string): Promise<number> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "attendance." });
  const v = entries.find((e) => e.key === "attendance.importUndoDays")?.value;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_IMPORT_UNDO_DAYS
    ? v
    : DEFAULT_IMPORT_UNDO_DAYS;
}

/**
 * The plan for a session-history import, worked out inside the caller's transaction `em` (so an undo can hold its locks from the plan
 * to the removal).
 */
async function planFor(
  a: ReturnType<typeof owner>,
  batchId: string,
  em: EntityManager,
): Promise<{
  plan: UndoPlan;
  removeIds: string[];
}> {
  const batch = await scheduling.importBatch({ batchId });
  if (batch.kind !== "session_history")
    throw coded.failedPrecondition(
      "attendance_import_not_undoable",
      "this import is not a session history",
    );
  const counts = new Map<string, number>();
  for (let i = 0; i < batch.createdIds.length; i += CHUNK) {
    const marks = await em.find(
      MarkRow,
      { eventId: { $in: batch.createdIds.slice(i, i + CHUNK) as never[] } },
      { filters: { scope: false } },
    );
    for (const m of marks)
      counts.set(m.eventId as string, (counts.get(m.eventId as string) ?? 0) + 1);
  }
  const usage = [...counts].map(([id, n]) => ({
    table: "events",
    id,
    usedBy: [`${n} attendance mark${n === 1 ? "" : "s"}`],
  }));
  const plan = planUndo(
    {
      id: batch.id,
      importedAt: batch.createdAt,
      status: batch.status,
      created: batch.createdIds.map((id) => ({ table: "events", id })),
    },
    usage,
    { order: ["events"], maxAgeDays: await undoWindowDays(a.tenantID) },
    new Date().toISOString(),
  );
  return { plan, removeIds: plan.ok ? plan.remove.map((r) => r.id) : [] };
}

/** Said in every session preview: the undo asks about attendance, RSVPs, bookings and waitlists only. */
export const SESSION_UNDO_LIMITS =
  "Sessions with attendance, RSVPs, bookings or a waitlist stay. Anything else that another part of the app links to a session is not checked.";

const previewOf = (batchId: string, plan: UndoPlan): UndoPreviewWire =>
  plan.ok
    ? {
        batchId,
        undoable: true,
        reason: null,
        willRemove: plan.counts.remove,
        willKeep: plan.counts.keep,
        kept: plan.keep.slice(0, LIST_CAP).map((k) => ({ sessionId: k.id, reasons: k.reasons })),
        limits: SESSION_UNDO_LIMITS,
      }
    : {
        batchId,
        undoable: false,
        reason: plan.reason,
        willRemove: 0,
        willKeep: 0,
        kept: [],
        limits: SESSION_UNDO_LIMITS,
      };

/** What an undo of this import would remove and what would stay: read it before confirming. Changes nothing. */
export const undoImportPreview = api(
  { expose: true, auth: true, method: "GET", path: "/attendance/imports/:batchId/undo-preview" },
  async (req: { batchId: string }): Promise<UndoPreviewWire> =>
    guard(async () => {
      const a = owner();
      const { plan } = await withTenant(await getOrm(), a, (em) => planFor(a, req.batchId, em));
      return previewOf(req.batchId, plan);
    }),
);

export interface UndoImportRequest {
  idempotencyKey: string;
  batchId: string;
  /** Must be true: the person has read the preview. */
  confirm: boolean;
}

export const undoImport = api(
  { expose: true, auth: true, method: "POST", path: "/attendance/imports/:batchId/undo" },
  async (req: UndoImportRequest): Promise<{ removed: number; kept: number }> =>
    guard(async () => {
      const a = owner();
      if (req.confirm !== true)
        throw coded.invalidArgument(
          "attendance_undo_confirmation_needed",
          "read the preview, then confirm the undo",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "undoImport",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            // Held from the plan to the removal: no import or correction can write marks in between. The registers of the
            // sessions are locked too, so a correction that has started waits for the removal and then finds no session.
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `attendance:${a.tenantID}:history`,
            ]);
            const batch = await scheduling.importBatch({ batchId: req.batchId });
            for (let i = 0; i < batch.createdIds.length; i += CHUNK)
              await em.find(
                RegisterRow,
                { eventId: { $in: batch.createdIds.slice(i, i + CHUNK) as never[] } },
                { filters: { scope: false }, lockMode: LockMode.PESSIMISTIC_WRITE },
              );
            const { plan, removeIds } = await planFor(a, req.batchId, em);
            // A batch already undone whose events did not all go out is let through: scheduling sends them again.
            if (!plan.ok && !(batch.status === "undone" && !batch.published))
              throw coded.failedPrecondition("attendance_import_not_undoable", plan.reason);
            return scheduling.removeImportedSessions({
              idempotencyKey: `${req.idempotencyKey}:remove`,
              batchId: req.batchId,
              eventIds: removeIds,
            });
          }),
      );
    }),
);

// --- undo of an attendance history import (the marks themselves) -----------------------------------------

/*
 * The marks an attendance-history run created (its own batch, recorded in the same transaction as the marks). The same rule decides:
 * only marks the run CREATED are candidates; a mark someone has corrected since (its revision moved, or its status is no longer the
 * recorded one) stays, with the reason; the registers the run created go only when no mark is left on them. Reports stop counting
 * the removed marks through `attendance-history-undone` (ids only; silent like the import).
 */

const pairOf = (id: string): [string, string] => {
  const i = id.indexOf(":");
  return [id.slice(0, i), id.slice(i + 1)];
};

async function marksPlanFor(em: EntityManager, batchId: string, tenantId: string) {
  const batch = await em.findOne(ImportBatchRow, { id: batchId as never });
  if (!batch) throw coded.notFound("attendance_import_not_found", "import not found");
  const pairs = batch.createdIds as string[];
  const events = [...new Set(pairs.map((x) => pairOf(x)[0]))];
  const marks = new Map<
    string,
    { revision: number; status: string; recordedStatus: string | null }
  >();
  for (let i = 0; i < events.length; i += CHUNK) {
    const rows = await em.find(
      MarkRow,
      { eventId: { $in: events.slice(i, i + CHUNK) as never[] } },
      { filters: { scope: false } },
    );
    for (const m of rows)
      marks.set(`${m.eventId}:${m.athleteId}`, {
        revision: m.revision,
        status: m.status,
        recordedStatus: m.recordedStatus ?? null,
      });
  }
  // A mark that is already gone is not part of what an undo could take out.
  const present = pairs.filter((x) => marks.has(x));
  const usage = present.flatMap((x) => {
    const m = marks.get(x)!;
    return m.revision > 0 || (m.recordedStatus !== null && m.status !== m.recordedStatus)
      ? [{ table: "marks", id: x, usedBy: ["a correction made after the import"] }]
      : [];
  });
  const plan = planUndo(
    {
      id: batch.id as string,
      importedAt: batch.createdAt.toISOString(),
      status: batch.status as "done" | "undone",
      created: present.map((id) => ({ table: "marks", id })),
    },
    usage,
    { order: ["marks"], maxAgeDays: await undoWindowDays(tenantId) },
    new Date().toISOString(),
  );
  return { batch, plan };
}

export interface MarksUndoPreviewWire {
  batchId: string;
  undoable: boolean;
  reason: string | null;
  willRemove: number;
  willKeep: number;
  /** Marks that stay and why (the first 200): session id and athlete id, never a name. */
  kept: { sessionId: string; athleteId: string; reasons: string[] }[];
}

export const undoMarksPreview = api(
  { expose: true, auth: true, method: "GET", path: "/attendance/history/:batchId/undo-preview" },
  async (req: { batchId: string }): Promise<MarksUndoPreviewWire> =>
    guard(async () => {
      const a = owner();
      const { plan } = await withTenant(await getOrm(), a, (em) =>
        marksPlanFor(em, req.batchId, a.tenantID),
      );
      return plan.ok
        ? {
            batchId: req.batchId,
            undoable: true,
            reason: null,
            willRemove: plan.counts.remove,
            willKeep: plan.counts.keep,
            kept: plan.keep.slice(0, LIST_CAP).map((k) => {
              const [sessionId, athleteId] = pairOf(k.id);
              return { sessionId, athleteId, reasons: k.reasons };
            }),
          }
        : {
            batchId: req.batchId,
            undoable: false,
            reason: plan.reason,
            willRemove: 0,
            willKeep: 0,
            kept: [],
          };
    }),
);

export const undoMarks = api(
  { expose: true, auth: true, method: "POST", path: "/attendance/history/:batchId/undo" },
  async (req: UndoImportRequest): Promise<{ removed: number; kept: number }> =>
    guard(async () => {
      const a = owner();
      if (req.confirm !== true)
        throw coded.invalidArgument(
          "attendance_undo_confirmation_needed",
          "read the preview, then confirm the undo",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "undoMarks",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
              `attendance:${a.tenantID}:history`,
            ]);
            const done = await em.findOne(ImportBatchRow, { id: req.batchId as never });
            if (done?.status === "undone") {
              // A retry after the commit: send what did not go out, from the stored list; a finished undo is refused.
              if (done.publishedAt)
                throw coded.failedPrecondition(
                  "attendance_import_not_undoable",
                  "This import has already been undone.",
                );
              const stored = (done.removedIds ?? []) as string[];
              return {
                removed: stored.map(pairOf),
                kept: (done.createdIds as string[]).length - stored.length,
                first: stored.length ? pairOf(stored[0]!)[0] : null,
              };
            }
            const { batch, plan } = await marksPlanFor(em, req.batchId, a.tenantID);
            if (!plan.ok)
              throw coded.failedPrecondition("attendance_import_not_undoable", plan.reason);
            const byEvent = new Map<string, string[]>();
            for (const r of plan.remove) {
              const [e, ath] = pairOf(r.id);
              byEvent.set(e, [...(byEvent.get(e) ?? []), ath]);
            }
            for (const [e, athletes] of byEvent)
              await em.nativeDelete(
                MarkRow,
                { eventId: e as never, athleteId: { $in: athletes as never[] } },
                { filters: { scope: false } },
              );
            // The registers this run created go only when no mark is left on them.
            for (const e of batch.createdRegisters as string[]) {
              const left = await em.count(
                MarkRow,
                { eventId: e as never },
                { filters: { scope: false } },
              );
              if (left === 0)
                await em.nativeDelete(
                  RegisterRow,
                  { eventId: e as never, state: "confirmed" },
                  { filters: { scope: false } },
                );
            }
            batch.status = "undone";
            batch.undoneAt = new Date();
            batch.undoneBy = a.userID as never;
            batch.removedIds = plan.remove.map((r) => r.id);
            await em.flush();
            return {
              removed: plan.remove.map((r) => pairOf(r.id)),
              kept: plan.counts.keep,
              first: [...byEvent.keys()][0] ?? null,
            };
          });
          for (let i = 0; i < out.removed.length; i += CHUNK)
            await attendanceHistoryUndone.publish({
              version: 1,
              dedupeKey: `attendance-history-undone:${req.batchId}:${i}`,
              tenantId: a.tenantID,
              marks: out.removed
                .slice(i, i + CHUNK)
                .map(([eventId, athleteId]) => ({ eventId: eventId!, athleteId: athleteId! })),
              occurredAt: new Date().toISOString(),
            });
          for (const e of [...new Set(out.removed.map((r) => r[0]!))].slice(0, LIST_CAP))
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, a.grantedPaths[0] ?? "root", "attendance", e, "update"),
              ),
            );
          await recordAudit(a, a.tenantID, {
            action: "attendance_register.import_undone",
            scopePath: a.grantedPaths[0] ?? "root",
            target: {
              type: "attendance_register",
              id: out.first ?? req.batchId,
              label: "import undone",
              eventId: out.first ?? undefined,
            },
            changes: [
              { field: "removed", after: out.removed.length, class: "public" },
              { field: "kept", after: out.kept, class: "public" },
            ],
            reason: "Import undone",
            idempotencyKey: req.idempotencyKey,
          });
          // Everything went out: note it, so a retry of this call knows there is nothing left to send.
          await withTenant(orm, a, async (em) => {
            const row = await em.findOne(ImportBatchRow, { id: req.batchId as never });
            if (row && !row.publishedAt) {
              row.publishedAt = new Date();
              await em.flush();
            }
          });
          return { removed: out.removed.length, kept: out.kept };
        },
      );
    }),
);
