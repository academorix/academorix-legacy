import type { OutboxItem } from "./outbox.ts";

/*
 * What another official's sign-in forgets on a shared phone. A pure plan over the rows the device holds, so
 * the node test checks it and both stores (`outbox-store.ts`, `outbox-idb.ts`) carry it out the same way.
 *
 *   forgotten   every pack and small fact (the day, the academies' contacts) of anyone else, their items the
 *               server already has, and the photo bytes nothing refers to any more
 *   kept        anyone else's UNSENT items (and the bytes of their photos): they were never sent, so they are
 *               never dropped here; they go when that official signs in again and the queue sends them
 */

export interface DeviceRows {
  items: readonly Pick<OutboxItem, "id" | "ownerId" | "state">[];
  packs: readonly { ownerId: string; inspectionId: string }[];
  metaKeys: readonly string[];
  blobs: readonly { id: string; ownerId: string }[];
}

export interface ForeignPurge {
  itemIds: string[];
  packs: { ownerId: string; inspectionId: string }[];
  metaKeys: string[];
  blobIds: string[];
}

/** The small facts are keyed `name:ownerId`; the sequence counter has no owner. */
export const isForeignMetaKey = (key: string, ownerId: string): boolean =>
  key.includes(":") && !key.endsWith(`:${ownerId}`);

export function planForeignPurge(rows: DeviceRows, ownerId: string): ForeignPurge {
  const itemIds = rows.items
    .filter((i) => i.ownerId !== ownerId && i.state === "sent")
    .map((i) => i.id);
  const gone = new Set(itemIds);
  const stillUsed = new Set(rows.items.filter((i) => !gone.has(i.id)).map((i) => i.id));
  return {
    itemIds,
    packs: rows.packs.filter((p) => p.ownerId !== ownerId),
    metaKeys: rows.metaKeys.filter((k) => isForeignMetaKey(k, ownerId)),
    blobIds: rows.blobs
      .filter((b) => b.ownerId !== ownerId && !stillUsed.has(b.id))
      .map((b) => b.id),
  };
}
