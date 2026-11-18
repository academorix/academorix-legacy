import type { OutboxItem } from "./outbox.ts";

/*
 * What another official's sign-in forgets on a shared phone. A pure plan over the rows the device holds, so
 * the node test checks it and both stores (`outbox-store.ts`, `outbox-idb.ts`) carry it out the same way.
 *
 *   forgotten   every pack and small fact (the day, the academies' contacts) of anyone else, their items the
 *               server already has, and the photo bytes nothing refers to any more
 *   kept        anyone else's UNSENT items (and the bytes of their photos) for at most `FOREIGN_UNSENT_MAX_DAYS`:
 *               they were never sent, so they are not dropped at once; they go when that official signs in again and
 *               the queue sends them, or when they are older than the limit (a shared phone must not hold another
 *               person's notes and photos for ever; assumed limit, owner / DPO to confirm)
 *   not built   encryption at rest (it needs a key the server gives the signed-in official, see
 *               `docs/oversight/BACKEND-BRIEF.md` section 12): until then the rows are readable by anyone with the
 *               phone's browser profile, which is why the limit exists
 */

/**
 * How long another official's unsent items may stay on a shared phone: the authority's setting
 * `VisitRules.foreignUnsentMaxDays` (default 14, range 1 to 30, loosening it asks for a second factor). The phone
 * keeps the last value it read (`META.foreignUnsentMaxDays`, written by the sync); this default applies until it has
 * read one, so a phone that never synced still forgets.
 */
export const FOREIGN_UNSENT_MAX_DAYS = 14;
export const FOREIGN_UNSENT_MAX_MS = FOREIGN_UNSENT_MAX_DAYS * 86_400_000;

/** The limit in days the phone read from the authority, or the default for anything that is not a sane number. */
export const foreignUnsentDaysOf = (stored: unknown): number =>
  typeof stored === "number" && Number.isInteger(stored) && stored >= 1 && stored <= 30
    ? stored
    : FOREIGN_UNSENT_MAX_DAYS;

export interface DeviceRows {
  items: readonly (Pick<OutboxItem, "id" | "ownerId" | "state"> & { createdAt?: number })[];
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

export function planForeignPurge(
  rows: DeviceRows,
  ownerId: string,
  now: number = Date.now(),
  maxDays: number = FOREIGN_UNSENT_MAX_DAYS,
): ForeignPurge {
  const tooOld = (i: { createdAt?: number }) =>
    i.createdAt !== undefined && now - i.createdAt > maxDays * 86_400_000;
  const itemIds = rows.items
    .filter((i) => i.ownerId !== ownerId && (i.state === "sent" || tooOld(i)))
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

/**
 * What a sign-out forgets of the OWNER's own rows (their packs and facts the store drops by key): their SENT items,
 * which the server already has, and the photo bytes nothing refers to any more. Unsent items stay, with their bytes.
 */
export function planOwnerPurge(
  rows: Pick<DeviceRows, "items" | "blobs">,
  ownerId: string,
): { itemIds: string[]; blobIds: string[] } {
  const itemIds = rows.items
    .filter((i) => i.ownerId === ownerId && i.state === "sent")
    .map((i) => i.id);
  const gone = new Set(itemIds);
  const stillUsed = new Set(rows.items.filter((i) => !gone.has(i.id)).map((i) => i.id));
  return {
    itemIds,
    blobIds: rows.blobs
      .filter((b) => b.ownerId === ownerId && !stillUsed.has(b.id))
      .map((b) => b.id),
  };
}
