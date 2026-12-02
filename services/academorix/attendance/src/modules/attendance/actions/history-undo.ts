import { planUndo, type ImportedRow, type RowUse, type UndoPlan } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { scheduling, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { announce, recordChange } from "../../../../../../platform/service-kit/realtime/changes";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "../../../../../../platform/service-kit/relations";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { ImportBatchRow, MarkRow, RegisterRow } from "../../../database/entities/entities";
import { attendanceHistoryUndone } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { DEFAULT_IMPORT_UNDO_DAYS, MAX_IMPORT_UNDO_DAYS } from "../attendance.settings";

/*
 * Undo for a session-history import (row MS-1e): the preview and the confirmed undo. Attendance runs it, not scheduling, because
 * attendance knows which imported sessions already have marks and already calls scheduling (so the dependency keeps its
 * direction). Only an owner or admin, the people who may load the history, can preview or undo, and only an import whose rows all
 * sit inside the part of the academy they manage (`events.manage` and owner or admin on each row's place, the import's own check).
 *
 * What goes is decided by the pure rule `planUndo` (@academorix/domain): only sessions the import CREATED are candidates; a
 * session that has attendance marks, RSVPs, a booking or a waitlist place, or that a person has worked on since the import (notes,
 * a plan, a lineup, coaches, a match, a picture: `sessionChangesSinceImport`), stays with the reason, so work done after the import
 * is never taken away; a batch already undone or older than the academy's window (default 14 days) is refused. Scheduling removes
 * exactly the sessions sent that are also in the batch's own created ids and still free under its row lock, whatever this caller
 * sent, and the empty registers of the removed sessions go with them. Nothing is deleted without `confirm: true` after the preview.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";
/** Sessions per marks lookup, so one query never carries an unbounded list. */
const CHUNK = 500;
/** Kept sessions listed in an answer; the count is always the full count. */
const LIST_CAP = 200;

/**
 * The door: an owner or admin who holds the imports' own permission (`events.manage`) somewhere. Each row's place is checked again
 * in the plan (`events.manage` and owner or admin on that node, as the import checks it).
 */
function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("attendance_import_owner_or_admin_only", ONLY_OWNER);
  requirePermission(a, "events.manage", null);
  return a;
}

type Caller = ReturnType<typeof owner>;

const batchStatus = (s: string): "done" | "undone" => (s === "undone" ? "undone" : "done");

export interface KeptSessionWire {
  sessionId: string;
  reasons: string[];
}

export interface UndoPreviewWire {
  batchId: string;
  /** false when the import cannot be undone at all (already undone, too old, outside your reach): `reason` says why. */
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

/** How many marks each of these sessions has, by session id. */
async function markCounts(em: EntityManager, ids: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (let i = 0; i < ids.length; i += CHUNK)
    for (const m of await em.find(
      MarkRow,
      { eventId: { $in: ids.slice(i, i + CHUNK) } },
      { filters: { scope: false } },
    ))
      counts.set(m.eventId, (counts.get(m.eventId) ?? 0) + 1);
  return counts;
}

/**
 * The plan for a session-history import, worked out inside the caller's transaction `em` (so an undo can hold its locks from the plan
 * to the removal).
 */
async function planFor(
  a: Caller,
  batchId: string,
  em: EntityManager,
): Promise<{ plan: UndoPlan; removeIds: string[]; status: "done" | "undone"; published: boolean }> {
  const batch = await scheduling.importBatch({ batchId });
  const ids = batch.sessions.map((s) => s.id);
  const counts = await markCounts(em, ids);
  const usage: RowUse[] = batch.sessions.flatMap((s) => {
    const n = counts.get(s.id) ?? 0;
    const usedBy = [...(n > 0 ? [`${n} attendance mark${n === 1 ? "" : "s"}`] : []), ...s.usedBy];
    return usedBy.length ? [{ table: "events", id: s.id, usedBy }] : [];
  });
  const outsideReach: ImportedRow[] = batch.sessions
    .filter((s) => !s.manageable)
    .map((s) => ({ table: "events", id: s.id }));
  const plan = planUndo(
    {
      id: batch.id,
      importedAt: batch.createdAt,
      status: batch.status,
      created: ids.map((id) => ({ table: "events", id })),
    },
    usage,
    { order: ["events"], maxAgeDays: await undoWindowDays(a.tenantID), outsideReach },
    new Date().toISOString(),
  );
  return {
    plan,
    removeIds: plan.ok ? plan.remove.map((r) => r.id) : [],
    status: batch.status,
    published: batch.published,
  };
}

/** Said in every session preview: what the undo checks, and what it does not. */
export const SESSION_UNDO_LIMITS =
  "Sessions with attendance, RSVPs, bookings or a waitlist stay, and so do sessions someone has worked on since the import (notes, a plan, a lineup, coaches, a match or a picture). Anything else that another part of the app links to a session is not checked.";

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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/attendance/imports/:batchId/undo-preview",
  },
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/imports/:batchId/undo",
  },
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
            const { plan, removeIds, status, published } = await planFor(a, req.batchId, em);
            // A batch already undone whose events did not all go out is let through: scheduling sends them again.
            if (!plan.ok && !(status === "undone" && !published))
              throw coded.failedPrecondition("attendance_import_not_undoable", plan.reason);
            for (let i = 0; i < removeIds.length; i += CHUNK)
              await em.find(
                RegisterRow,
                { eventId: { $in: removeIds.slice(i, i + CHUNK) } },
                { filters: { scope: false }, lockMode: LockMode.PESSIMISTIC_WRITE },
              );
            const out = await scheduling.removeImportedSessions({
              idempotencyKey: `${req.idempotencyKey}:remove`,
              batchId: req.batchId,
              eventIds: removeIds,
            });
            // The registers of the sessions just removed go too (a coach may have opened one, empty, before the undo). Only a
            // register with no mark: a removed session had none, and a mark written meanwhile would keep its register.
            for (let i = 0; i < out.removedIds.length; i += CHUNK) {
              const chunk = out.removedIds.slice(i, i + CHUNK);
              const marked = new Set((await markCounts(em, chunk)).keys());
              const empty = chunk.filter((id) => !marked.has(id));
              if (empty.length)
                await em.nativeDelete(
                  RegisterRow,
                  { eventId: { $in: empty } },
                  { filters: { scope: false } },
                );
            }
            return { removed: out.removed, kept: out.kept };
          }),
      );
    }),
);

// --- undo of an attendance history import (the marks themselves) -----------------------------------------

/*
 * The marks an attendance-history run created (its own batch, recorded in the same transaction as the marks). The same rule decides:
 * only marks the run CREATED are candidates; a mark someone has corrected since (its revision moved, or its status is no longer the
 * recorded one) stays, with the reason; a mark outside the part of the academy the caller manages refuses the undo; the registers
 * the run created go only when no mark is left on them. The marks are locked from the plan to the delete, and each delete names the
 * revision and status it planned on, so a correction that lands in between keeps its mark. Reports stop counting the removed marks
 * through `attendance-history-undone` (ids only; silent like the import).
 */

const pairOf = (id: string): [string, string] => {
  const i = id.indexOf(":");
  return [id.slice(0, i), id.slice(i + 1)];
};

const pairKey = (eventId: string, athleteId: string): string => `${eventId}:${athleteId}`;

interface MarkState {
  revision: number;
  status: string;
  recordedStatus: string | null;
  scopePath: string;
}

async function marksPlanFor(em: EntityManager, a: Caller, batchId: string, lock: boolean) {
  const batch = await em.findOne(
    ImportBatchRow,
    { id: batchId },
    lock ? { lockMode: LockMode.PESSIMISTIC_WRITE } : {},
  );
  if (!batch || batch.kind !== "attendance_history")
    throw coded.notFound("attendance_import_not_found", "import not found");
  const pairs = batch.createdIds;
  const events = [...new Set(pairs.map((x) => pairOf(x)[0]))];
  const marks = new Map<string, MarkState>();
  for (let i = 0; i < events.length; i += CHUNK) {
    const rows = await em.find(
      MarkRow,
      { eventId: { $in: events.slice(i, i + CHUNK) } },
      lock
        ? { filters: { scope: false }, lockMode: LockMode.PESSIMISTIC_WRITE }
        : { filters: { scope: false } },
    );
    for (const m of rows)
      marks.set(pairKey(m.eventId, m.athleteId), {
        revision: m.revision,
        status: m.status,
        recordedStatus: m.recordedStatus ?? null,
        scopePath: m.scopePath,
      });
  }
  // A mark that is already gone is not part of what an undo could take out.
  const present = pairs.filter((x) => marks.has(x));
  const usage: RowUse[] = [];
  const outsideReach: ImportedRow[] = [];
  for (const x of present) {
    const m = marks.get(x);
    if (!m) continue;
    if (m.revision > 0 || (m.recordedStatus !== null && m.status !== m.recordedStatus))
      usage.push({ table: "marks", id: x, usedBy: ["a correction made after the import"] });
    if (!can(a, "events.manage", m.scopePath) || !isOwnerOrAdminOn(a, m.scopePath))
      outsideReach.push({ table: "marks", id: x });
  }
  const plan = planUndo(
    {
      id: batch.id,
      importedAt: batch.createdAt.toISOString(),
      status: batchStatus(batch.status),
      created: present.map((id) => ({ table: "marks", id })),
    },
    usage,
    { order: ["marks"], maxAgeDays: await undoWindowDays(a.tenantID), outsideReach },
    new Date().toISOString(),
  );
  return { batch, plan, marks };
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/attendance/history/:batchId/undo-preview",
  },
  async (req: { batchId: string }): Promise<MarksUndoPreviewWire> =>
    guard(async () => {
      const a = owner();
      const { plan } = await withTenant(await getOrm(), a, (em) =>
        marksPlanFor(em, a, req.batchId, false),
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
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/attendance/history/:batchId/undo",
  },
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
            const done = await em.findOne(ImportBatchRow, { id: req.batchId });
            if (done && done.kind === "attendance_history" && done.status === "undone") {
              // A retry after the commit: send what did not go out, from the stored list; a finished undo is refused.
              if (done.publishedAt)
                throw coded.failedPrecondition(
                  "attendance_import_not_undoable",
                  "This import has already been undone.",
                );
              const stored = done.removedIds ?? [];
              return {
                removed: stored.map(pairOf),
                kept: done.createdIds.length - stored.length,
              };
            }
            const { batch, plan, marks } = await marksPlanFor(em, a, req.batchId, true);
            if (!plan.ok)
              throw coded.failedPrecondition("attendance_import_not_undoable", plan.reason);
            // Each delete names the revision and status it planned on: a mark changed since (it cannot be, under the lock, but the
            // delete does not rely on it) stays, and only what was really deleted is counted.
            const removed: [string, string][] = [];
            for (const r of plan.remove) {
              const [eventId, athleteId] = pairOf(r.id);
              const m = marks.get(r.id);
              if (!m) continue;
              const n = await em.nativeDelete(
                MarkRow,
                { eventId, athleteId, revision: m.revision, status: m.status },
                { filters: { scope: false } },
              );
              if (n > 0) removed.push([eventId, athleteId]);
            }
            // The registers this run created go only when no mark is left on them.
            for (const e of batch.createdRegisters) {
              const left = await em.count(MarkRow, { eventId: e }, { filters: { scope: false } });
              if (left === 0)
                await em.nativeDelete(
                  RegisterRow,
                  { eventId: e, state: "confirmed" },
                  { filters: { scope: false } },
                );
            }
            batch.status = "undone";
            batch.undoneAt = new Date();
            batch.undoneBy = a.userID;
            batch.removedIds = removed.map(([e, ath]) => pairKey(e, ath));
            await em.flush();
            return { removed, kept: batch.createdIds.length - removed.length };
          });
          for (let i = 0; i < out.removed.length; i += CHUNK)
            await attendanceHistoryUndone.publish({
              version: 1,
              dedupeKey: `attendance-history-undone:${req.batchId}:${i}`,
              tenantId: a.tenantID,
              marks: out.removed
                .slice(i, i + CHUNK)
                .map(([eventId, athleteId]) => ({ eventId, athleteId })),
              occurredAt: new Date().toISOString(),
            });
          const sessions = [...new Set(out.removed.map(([eventId]) => eventId))];
          for (const e of sessions.slice(0, LIST_CAP))
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, a.grantedPaths[0] ?? "root", "attendance", e, "update"),
              ),
            );
          const first = sessions[0] ?? null;
          await recordAudit(a, a.tenantID, {
            action: "attendance_register.import_undone",
            scopePath: a.grantedPaths[0] ?? "root",
            target: {
              type: "attendance_register",
              id: first ?? req.batchId,
              label: "import undone",
              eventId: first ?? undefined,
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
            const row = await em.findOne(ImportBatchRow, { id: req.batchId });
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
