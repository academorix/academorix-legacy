import type { SyncVisit, VisitPack } from "@academorix/oversight-api";

import type { SqlDriver } from "../data/sql";
import { syncedRecords } from "../data/sync";
import type { Outbox } from "../outbox/outbox";
import type { OutboxDraft, OutboxItem } from "../outbox/types";
import type { PlannedAction } from "./actions";
import { createVisitJournal, type JournalEntry } from "./journal";
import { syncVisitOf, visitPackOf } from "./work";

/*
 * The visit's records in the encrypted store (M2, ACA-1329): reading a visit (its pack, its row, its
 * journal), keeping an action (the journal row first, then the outbox item that carries it, linked),
 * discarding a refused one (the item and its row together), and forgetting visits the phone no
 * longer keeps once nothing waits for them.
 *
 * Pure: the driver and the outbox are handed in; runs in node (lib/inspect/inspect.test.ts).
 */

export interface VisitRecords {
  pack: VisitPack | null;
  visit: SyncVisit | null;
  entries: JournalEntry[];
}

export async function loadVisit(db: SqlDriver, inspectionId: string): Promise<VisitRecords> {
  const [packs, visits, entries] = await Promise.all([
    syncedRecords(db, "visit_pack"),
    syncedRecords(db, "visit"),
    createVisitJournal(db).list(inspectionId),
  ]);
  const packRow = packs.find((r) => r.id === inspectionId);
  const visitRow = visits.find((r) => r.id === inspectionId);
  return {
    pack: packRow ? visitPackOf(packRow.body) : null,
    visit: visitRow ? syncVisitOf(visitRow.body) : null,
    entries,
  };
}

/** What keeping an action needs of the data layer. */
export interface ActionTarget {
  db: SqlDriver;
  enqueue(draft: OutboxDraft): Promise<OutboxItem>;
}

/**
 * Keeps an action: its journal row, then the outbox item that carries it. An answer sends the row's
 * number as its `seq` (the device's own sequence). A draft the outbox would not take leaves no row.
 */
export async function performAction(
  target: ActionTarget,
  inspectionId: string,
  planned: PlannedAction,
  now: number,
): Promise<{ entry: JournalEntry; item: OutboxItem }> {
  const journal = createVisitJournal(target.db);
  const entry = await journal.append(inspectionId, planned.journal, now);
  const draft: OutboxDraft =
    planned.draft.call === "submitItemAnswer"
      ? { ...planned.draft, input: { ...planned.draft.input, seq: entry.seq } }
      : planned.draft;
  let item: OutboxItem;
  try {
    item = await target.enqueue(draft);
  } catch (error) {
    await journal.remove(inspectionId, entry.seq);
    throw error;
  }
  await journal.linkOutbox(inspectionId, entry.seq, item.id);
  return { entry: { ...entry, outboxId: item.id }, item };
}

/** Discards a change the server refused: the outbox item and the journal row it carried. */
export async function discardChange(
  db: SqlDriver,
  outbox: Pick<Outbox, "discard">,
  outboxId: string,
): Promise<void> {
  await outbox.discard(outboxId);
  await createVisitJournal(db).removeByOutbox(outboxId);
}

/**
 * Forgets the journal of every visit the phone no longer keeps (no `visit` or `visit_pack` record)
 * once nothing of it waits in the outbox. Answers how many rows went.
 */
export async function pruneVisitJournal(
  db: SqlDriver,
  outbox: readonly Pick<OutboxItem, "recordKey">[],
): Promise<number> {
  const [packs, visits] = await Promise.all([
    syncedRecords(db, "visit_pack"),
    syncedRecords(db, "visit"),
  ]);
  const keep = new Set<string>([...packs.map((r) => r.id), ...visits.map((r) => r.id)]);
  for (const item of outbox)
    if (item.recordKey.startsWith("visit:")) keep.add(item.recordKey.slice("visit:".length));
  return createVisitJournal(db).prune(keep);
}
