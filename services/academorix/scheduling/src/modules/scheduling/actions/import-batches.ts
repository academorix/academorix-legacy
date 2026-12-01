import { sessionChangesSinceImport } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { announce, recordChange } from "../../../../../../platform/service-kit/realtime/changes";
import { isOwnerOrAdmin, isOwnerOrAdminOn } from "../../../../../../platform/service-kit/relations";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit } from "../../../../../../platform/iam/src/modules/iam/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  EventRow,
  ImportBatchRow,
  RsvpRow,
  SessionBookingRow,
  SessionWaitlistRow,
  type Event as EventEntity,
} from "../../../database/entities/entities";
import { sessionHistoryUndone } from "../../../infra/topics";
import { getOrm } from "../../../../../messaging/src/database/orm";

/*
 * Undo for an import, scheduling's half (row MS-1e): the record of a session-history run and the one door that takes its created
 * sessions out again. Internal: attendance orchestrates an undo (it knows which sessions already have marks, and already calls
 * scheduling, so the dependency keeps its direction), and the caller's AuthData is forwarded. Only an owner or admin, the same
 * people who may load the history, can read a batch or remove its sessions, and only for sessions inside the part of the academy
 * they manage (`events.manage` and owner or admin on each session's place, the import's own check): one session outside it refuses
 * the whole undo.
 *
 * The removal is cautious three times over: attendance decides which sessions may go (the pure rule `planUndo` in
 * @academorix/domain), and here, under a row lock, a session is removed only when it IS in the batch's created ids, nothing in
 * scheduling hangs on it (an RSVP, a booking, a waitlist place) and nobody has worked on it since the import (notes, a plan, a
 * lineup, coaches, resources, a match, a meeting time, a picture, a version bump: `sessionChangesSinceImport`). Everything else stays
 * and is counted as kept. Nothing is published on `session-changed` (that topic notifies families); the only signal is the ids-only
 * live record change so open tables refresh. A batch goes `done` -> `undone` once; a second removal is refused. The sessions removed
 * are stored on the batch in the same transaction as the removal, and the events, live changes and audit line go out AFTER the
 * commit: if that part fails, a retry of the same call sends them again from the stored list (`published_at` says when it went), so
 * Reports never keeps counting a removed session.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";
/** Sessions per lookup, so one query never carries an unbounded list. */
const CHUNK = 500;

const notFound = () => coded.notFound("scheduling_import_not_found", "import not found");

/** The door: an owner or admin who holds `events.manage` somewhere; each session's place is checked again below. */
function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("scheduling_history_owner_or_admin_only", ONLY_OWNER);
  requirePermission(a, "events.manage", null);
  return a;
}

type Caller = ReturnType<typeof owner>;

const batchStatus = (s: string): "done" | "undone" => (s === "undone" ? "undone" : "done");

/** One created session that still exists, as an undo sees it. Ids only, never a title or a name. */
export interface ImportedSessionWire {
  id: string;
  /** The caller is an owner or admin over this session's place: false refuses the undo. */
  manageable: boolean;
  /** What in scheduling hangs on it or what people did to it since the import; empty = it may go. */
  usedBy: string[];
}

export interface ImportBatchWire {
  id: string;
  kind: "session_history";
  status: "done" | "undone";
  createdAt: string;
  /** How many sessions the run created. */
  created: number;
  /** The created sessions that still exist, with what an undo has to know about each. */
  sessions: ImportedSessionWire[];
  /** An undone batch whose events and audit line have all gone out; false while a retry still has to send them. */
  published: boolean;
}

/** What hangs on these sessions in scheduling (an RSVP, a booking, a waitlist place), by session id. */
async function scheduleUse(
  em: EntityManager,
  ids: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const add = (id: string, why: string) => {
    const list = out.get(id) ?? [];
    if (!list.includes(why)) list.push(why);
    out.set(id, list);
  };
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    for (const r of await em.find(
      RsvpRow,
      { eventId: { $in: chunk } },
      { filters: { scope: false } },
    ))
      add(r.eventId, "RSVPs");
    for (const r of await em.find(
      SessionBookingRow,
      { eventId: { $in: chunk } },
      { filters: { scope: false } },
    ))
      add(r.eventId, "a booking");
    for (const r of await em.find(
      SessionWaitlistRow,
      { eventId: { $in: chunk } },
      { filters: { scope: false } },
    ))
      add(r.eventId, "a waitlist place");
  }
  return out;
}

const workDone = (e: EventEntity): string[] =>
  sessionChangesSinceImport({
    version: e.version,
    notes: e.notes ?? null,
    sessionPlanId: e.sessionPlanId ?? null,
    lineupId: e.lineupId ?? null,
    coachStaffIds: e.coachStaffIds,
    resourceIds: e.resourceIds,
    fixtureId: e.fixtureId ?? null,
    meetAt: e.meetAt ? e.meetAt.toISOString() : null,
    pictureFileId: e.pictureFileId ?? null,
    importedAt: e.importedAt ? e.importedAt.toISOString() : null,
    updatedAt: e.updatedAt.toISOString(),
  });

/** The created sessions that still exist, each with whether the caller may manage it and what keeps it. */
async function sessionsOf(
  em: EntityManager,
  a: Caller,
  ids: readonly string[],
  lock: boolean,
): Promise<{ sessions: ImportedSessionWire[]; rows: EventEntity[] }> {
  const rows: EventEntity[] = [];
  for (let i = 0; i < ids.length; i += CHUNK)
    rows.push(
      ...(await em.find(
        EventRow,
        { id: { $in: ids.slice(i, i + CHUNK) } },
        lock
          ? { filters: { scope: false }, lockMode: LockMode.PESSIMISTIC_WRITE }
          : { filters: { scope: false } },
      )),
    );
  const use = await scheduleUse(
    em,
    rows.map((e) => e.id),
  );
  const sessions = rows
    .map((e) => ({
      id: e.id,
      manageable: can(a, "events.manage", e.scopePath) && isOwnerOrAdminOn(a, e.scopePath),
      usedBy: [...(use.get(e.id) ?? []), ...workDone(e)],
    }))
    .sort((x, y) => x.id.localeCompare(y.id));
  return { sessions, rows };
}

export const importBatch = api(
  { expose: false, auth: true, method: "POST", path: "/internal/schedule/imports/read" },
  async (req: { batchId: string }): Promise<ImportBatchWire> =>
    guard(async () => {
      const a = owner();
      return withTenant(await getOrm(), a, async (em): Promise<ImportBatchWire> => {
        const row = await em.findOne(ImportBatchRow, { id: req.batchId });
        if (!row || row.kind !== "session_history") throw notFound();
        const { sessions } = await sessionsOf(em, a, row.createdIds, false);
        return {
          id: row.id,
          kind: "session_history",
          status: batchStatus(row.status),
          createdAt: row.createdAt.toISOString(),
          created: row.createdIds.length,
          sessions,
          published: row.publishedAt !== null && row.publishedAt !== undefined,
        };
      });
    }),
);

export interface RemoveImportedRequest {
  idempotencyKey: string;
  batchId: string;
  /** The sessions attendance decided may go: each must be in the batch's created ids. */
  eventIds: string[];
}

export interface RemoveImportedResult {
  removed: number;
  kept: number;
  /** The sessions removed, ids only (attendance clears their empty registers). */
  removedIds: string[];
}

type Removed = { id: string; scopePath: string };

/** The events, live changes and audit line of a finished removal; safe to run again (events carry a stable dedupe key). */
async function publishRemoval(
  a: Caller,
  batchId: string,
  removed: readonly Removed[],
  kept: number,
  idempotencyKey: string,
): Promise<void> {
  for (const e of removed.slice(0, 200))
    await announce(
      recordChanged.publish(recordChange(a.tenantID, e.scopePath, "event", e.id, "delete")),
    );
  // Reports stop counting the removed sessions (ids only; silent like the import).
  const PUBLISH_BATCH = 500;
  for (let i = 0; i < removed.length; i += PUBLISH_BATCH)
    await sessionHistoryUndone.publish({
      version: 1,
      dedupeKey: `session-history-undone:${batchId}:${i}`,
      tenantId: a.tenantID,
      eventIds: removed.slice(i, i + PUBLISH_BATCH).map((e) => e.id),
      occurredAt: new Date().toISOString(),
    });
  await recordAudit(a, a.tenantID, {
    action: "session.import_undone",
    scopePath: removed[0]?.scopePath ?? a.grantedPaths[0] ?? "root",
    target: { type: "session", id: batchId, label: "import undone" },
    changes: [
      { field: "removed", after: removed.length, class: "public" },
      { field: "kept", after: kept, class: "public" },
    ],
    reason: "Import undone",
    idempotencyKey,
  });
}

export const removeImportedSessions = api(
  { expose: false, auth: true, method: "POST", path: "/internal/schedule/imports/remove" },
  async (req: RemoveImportedRequest): Promise<RemoveImportedResult> =>
    guard(async () => {
      const a = owner();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removeImportedSessions",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(
              ImportBatchRow,
              { id: req.batchId },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            if (!row || row.kind !== "session_history") throw notFound();
            const created = new Set(row.createdIds);
            if (row.status === "undone") {
              // A retry after the commit: send what did not go out, from the stored list; a finished undo is refused.
              if (row.publishedAt)
                throw coded.failedPrecondition(
                  "scheduling_import_not_undoable",
                  "this import has already been undone",
                );
              const removed = row.removedIds ?? [];
              return { removed, kept: created.size - removed.length };
            }
            // Locked while we look and delete, so nothing here changes between the check and the delete.
            const { sessions, rows } = await sessionsOf(em, a, row.createdIds, true);
            // The whole batch or nothing: a session outside the caller's part of the academy refuses the undo.
            if (sessions.some((s) => !s.manageable))
              throw coded.permissionDenied(
                "scheduling_import_outside_your_scope",
                "part of this import is outside the part of the academy you manage",
              );
            const wanted = new Set((req.eventIds ?? []).filter((id) => created.has(id)));
            const free = new Set(sessions.filter((s) => s.usedBy.length === 0).map((s) => s.id));
            const removed: Removed[] = rows
              .filter((e) => wanted.has(e.id) && free.has(e.id))
              .map((e) => ({ id: e.id, scopePath: e.scopePath }));
            for (let i = 0; i < removed.length; i += CHUNK)
              await em.nativeDelete(
                EventRow,
                { id: { $in: removed.slice(i, i + CHUNK).map((e) => e.id) } },
                { filters: { scope: false } },
              );
            row.status = "undone";
            row.undoneAt = new Date();
            row.undoneBy = a.userID;
            row.removedIds = removed;
            await em.flush();
            return { removed, kept: created.size - removed.length };
          });
          await publishRemoval(a, req.batchId, out.removed, out.kept, req.idempotencyKey);
          await withTenant(orm, a, async (em) => {
            const row = await em.findOne(ImportBatchRow, { id: req.batchId });
            if (row && !row.publishedAt) {
              row.publishedAt = new Date();
              await em.flush();
            }
          });
          return {
            removed: out.removed.length,
            kept: out.kept,
            removedIds: out.removed.map((e) => e.id),
          };
        },
      );
    }),
);
