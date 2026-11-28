import { withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { isOwnerOrAdmin } from "../../lib/relations";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  EventRow,
  ImportBatchRow,
  RsvpRow,
  SessionBookingRow,
  SessionWaitlistRow,
} from "./entities";
import { sessionHistoryUndone } from "./events";
import { getOrm } from "./orm";

/*
 * Undo for an import, scheduling's half (row MS-1e): the record of a session-history run and the one door that takes its created
 * sessions out again. Internal: attendance orchestrates an undo (it knows which sessions already have marks, and already calls
 * scheduling, so the dependency keeps its direction), and the caller's AuthData is forwarded. Only an owner or admin, the same
 * people who may load the history, can read a batch or remove its sessions.
 *
 * The removal is cautious twice over: attendance decides which sessions may go (the pure rule `planUndo` in @academorix/domain),
 * and here a session is removed only when it IS in the batch's created ids, whatever the caller sent. Nothing is published on
 * `session-changed` (that topic notifies families); the only signal is the ids-only live record change so open tables refresh.
 * A batch goes `done` -> `undone` once; a second removal is refused. A session that something in scheduling still hangs on (an
 * RSVP, a booking, a waitlist place) is never removed; it stays and is counted as kept. The sessions removed are stored on the batch
 * in the same transaction as the removal, and the events, live changes and audit line go out AFTER the commit: if that part fails,
 * a retry of the same call sends them again from the stored list (`published_at` says when it went), so Reports never keeps
 * counting a removed session.
 */

const ONLY_OWNER = "only an academy owner or admin can undo an import";

const notFound = () => coded.notFound("scheduling_import_not_found", "import not found");

function owner() {
  const a = tenantCaller();
  if (!isOwnerOrAdmin(a))
    throw coded.permissionDenied("scheduling_history_owner_or_admin_only", ONLY_OWNER);
  return a;
}

export interface ImportBatchWire {
  id: string;
  kind: "session_history";
  status: "done" | "undone";
  createdAt: string;
  /** Ids of the sessions the run created, ids only. */
  createdIds: string[];
  /** An undone batch whose events and audit line have all gone out; false while a retry still has to send them. */
  published: boolean;
}

export const importBatch = api(
  { expose: false, auth: true, method: "POST", path: "/internal/schedule/imports/read" },
  async (req: { batchId: string }): Promise<ImportBatchWire> =>
    guard(async () => {
      const a = owner();
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(ImportBatchRow, { id: req.batchId as never });
        if (!row) throw notFound();
        return {
          id: row.id as string,
          kind: row.kind as "session_history",
          status: row.status as "done" | "undone",
          createdAt: row.createdAt.toISOString(),
          createdIds: row.createdIds as string[],
          published: row.publishedAt !== null,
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

type Removed = { id: string; scopePath: string };

/** The events, live changes and audit line of a finished removal; safe to run again (events carry a stable dedupe key). */
async function publishRemoval(
  a: ReturnType<typeof owner>,
  batchId: string,
  removed: Removed[],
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
  async (req: RemoveImportedRequest): Promise<{ removed: number; kept: number }> =>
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
            const row = await em.findOne(ImportBatchRow, { id: req.batchId as never });
            if (!row) throw notFound();
            const created = new Set(row.createdIds as string[]);
            if (row.status === "undone") {
              // A retry after the commit: send what did not go out, from the stored list; a finished undo is refused.
              if (row.publishedAt)
                throw coded.failedPrecondition(
                  "scheduling_import_not_undoable",
                  "this import has already been undone",
                );
              const removed = (row.removedIds ?? []) as Removed[];
              return { removed, kept: created.size - removed.length, again: true };
            }
            const wanted = [...new Set(req.eventIds ?? [])].filter((id) => created.has(id));
            const ids = wanted as never[];
            // Locked while we look and delete, so nothing here changes between the check and the delete.
            const events = wanted.length
              ? await em.find(
                  EventRow,
                  { id: { $in: ids } },
                  { filters: { scope: false }, lockMode: LockMode.PESSIMISTIC_WRITE },
                )
              : [];
            // What in scheduling still hangs on a session: it stays.
            const used = new Set<string>();
            if (wanted.length) {
              for (const r of await em.find(
                RsvpRow,
                { eventId: { $in: ids } },
                { filters: { scope: false } },
              ))
                used.add(r.eventId as string);
              for (const r of await em.find(
                SessionBookingRow,
                { eventId: { $in: ids } },
                { filters: { scope: false } },
              ))
                used.add(r.eventId as string);
              for (const r of await em.find(
                SessionWaitlistRow,
                { eventId: { $in: ids } },
                { filters: { scope: false } },
              ))
                used.add(r.eventId as string);
            }
            const removed: Removed[] = events
              .filter((e) => !used.has(e.id as string))
              .map((e) => ({ id: e.id as string, scopePath: e.scopePath }));
            if (removed.length)
              await em.nativeDelete(
                EventRow,
                { id: { $in: removed.map((e) => e.id) as never[] } },
                { filters: { scope: false } },
              );
            row.status = "undone";
            row.undoneAt = new Date();
            row.undoneBy = a.userID as never;
            row.removedIds = removed;
            await em.flush();
            return { removed, kept: created.size - removed.length, again: false };
          });
          await publishRemoval(a, req.batchId, out.removed, out.kept, req.idempotencyKey);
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
