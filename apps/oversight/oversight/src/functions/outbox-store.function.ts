import type { OutboxItem } from "./outbox.function.ts";
import { foreignUnsentDaysOf, planForeignPurge, planOwnerPurge } from "./outbox-purge.function.ts";
import type { PackRecord } from "./visit-pack.function.ts";

/*
 * What the outbox keeps on the phone, as an interface: the items, the photos' bytes, the visit packs and
 * a few small facts (the sequence counter, the last day read, the lock). The device's implementation is
 * `outbox-vault.ts` (every entry sealed under the signed-in official's key in the encrypted device vault);
 * this file holds the interface and an in-memory one for a page with no key or no WebCrypto (the app then
 * says that what waits is kept only while the page is open). No React, no browser object.
 */

export interface BlobRecord {
  id: string;
  ownerId: string;
  blob: Blob;
  sha256: string;
}

/** The last good read of the caller's day, kept to draw the app offline. */
export interface MetaValue {
  [key: string]: unknown;
}

export interface OutboxStore {
  /**
   * The signed-in official's OWN items, oldest sequence first, and the last sequence number given (a counter of the
   * phone, not of anyone). There is no call that returns another official's items or payloads.
   */
  load(ownerId: string): Promise<{ items: OutboxItem[]; seq: number }>;
  /** Writes (inserts or replaces) the items, in one transaction. */
  putItems(items: readonly OutboxItem[]): Promise<void>;
  deleteItems(ids: readonly string[]): Promise<void>;
  /** The next local sequence number: unique and increasing, kept across reloads. */
  nextSeq(): Promise<number>;

  putBlob(record: BlobRecord): Promise<void>;
  /** A photo's bytes, only when they are the given official's: another official's are `undefined`. */
  getBlob(id: string, ownerId: string): Promise<BlobRecord | undefined>;
  deleteBlobs(ids: readonly string[]): Promise<void>;

  putPack(pack: PackRecord): Promise<void>;
  getPack(ownerId: string, inspectionId: string): Promise<PackRecord | undefined>;
  listPacks(ownerId: string): Promise<PackRecord[]>;
  deletePacks(ownerId: string, inspectionIds: readonly string[]): Promise<void>;

  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;

  /**
   * The sign-out: forgets the owner's packs and facts, their SENT items (the server has them) and the photo bytes
   * nothing refers to (`planOwnerPurge`). Their unsent items and those items' bytes stay: nothing unsent is lost.
   */
  clearOwner(ownerId: string): Promise<void>;
  /**
   * Another official signs in on this phone: forgets everyone else's packs and facts, their sent items and the
   * bytes nothing refers to (`planForeignPurge`). Their unsent items stay for at most `FOREIGN_UNSENT_MAX_DAYS`, then they and their bytes go.
   */
  clearOthers(ownerId: string, now?: number): Promise<void>;
}

/** The keys of the small facts. */
export const META = {
  /** The authority's `foreignUnsentMaxDays` as the sync last read it (no owner: it is not forgotten with anyone's facts). */
  foreignUnsentMaxDays: "foreignUnsentMaxDays",
  home: (ownerId: string) => `home:${ownerId}`,
  syncedAt: (ownerId: string) => `synced:${ownerId}`,
  listed: (ownerId: string) => `listed:${ownerId}`,
  locked: (ownerId: string) => `locked:${ownerId}`,
  /** The visit's pinned pack (the typed checklist), kept beside its older checklist for working offline. */
  visitPack: (ownerId: string, inspectionId: string) => `vpack:${inspectionId}:${ownerId}`,
  /** The device's record of the answers given in a visit (`answer-ledger.ts`). */
  answers: (ownerId: string, inspectionId: string) => `answers:${inspectionId}:${ownerId}`,
} as const;

/** An in-memory store: the same behaviour with no browser (tests, and a browser that refuses storage). */
/**
 * The store with a way to close it for good. After `close()` the day, the packs and the small facts are no longer
 * written, nor are photo bytes (work still in flight when the app goes away, a sync or a scan that finishes late, must
 * not write them back after the device has forgotten them); the items still write, so nothing unsent is lost.
 */
export function closableStore(store: OutboxStore): { store: OutboxStore; close(): void } {
  let closed = false;
  return {
    store: {
      ...store,
      putPack: async (pack) => {
        if (!closed) await store.putPack(pack);
      },
      // Photo bytes are the most personal thing in the store: a scan that finishes after the device forgot does not
      // write them back with no item pointing at them (the item that named them then says "the bytes are gone").
      putBlob: async (record) => {
        if (!closed) await store.putBlob(record);
      },
      setMeta: async (key, value) => {
        if (!closed) await store.setMeta(key, value);
      },
    },
    close: () => {
      closed = true;
    },
  };
}

export function createMemoryStore(): OutboxStore {
  const items = new Map<string, OutboxItem>();
  const blobs = new Map<string, BlobRecord>();
  const packs = new Map<string, PackRecord>();
  const meta = new Map<string, unknown>();
  let seq = 0;
  const packKey = (o: string, i: string) => `${o}\u0000${i}`;
  return {
    async load(ownerId) {
      const mine = [...items.values()].filter((i) => i.ownerId === ownerId);
      return { items: mine.sort((a, b) => a.seq - b.seq), seq };
    },
    async putItems(list) {
      for (const i of list) items.set(i.id, structuredClone(i));
    },
    async deleteItems(ids) {
      for (const id of ids) items.delete(id);
    },
    async nextSeq() {
      seq += 1;
      return seq;
    },
    async putBlob(record) {
      blobs.set(record.id, record);
    },
    async getBlob(id, ownerId) {
      const found = blobs.get(id);
      return found && found.ownerId === ownerId ? found : undefined;
    },
    async deleteBlobs(ids) {
      for (const id of ids) blobs.delete(id);
    },
    async putPack(pack) {
      packs.set(packKey(pack.ownerId, pack.inspectionId), structuredClone(pack));
    },
    async getPack(ownerId, inspectionId) {
      return packs.get(packKey(ownerId, inspectionId));
    },
    async listPacks(ownerId) {
      return [...packs.values()].filter((p) => p.ownerId === ownerId);
    },
    async deletePacks(ownerId, ids) {
      for (const id of ids) packs.delete(packKey(ownerId, id));
    },
    async getMeta<T>(key: string) {
      return meta.get(key) as T | undefined;
    },
    async setMeta(key, value) {
      meta.set(key, structuredClone(value));
    },
    async deleteMeta(key) {
      meta.delete(key);
    },
    async clearOwner(ownerId) {
      for (const [k, p] of packs) if (p.ownerId === ownerId) packs.delete(k);
      for (const k of meta.keys()) if (k.endsWith(`:${ownerId}`)) meta.delete(k);
      const plan = planOwnerPurge(
        { items: [...items.values()], blobs: [...blobs.values()] },
        ownerId,
      );
      for (const id of plan.itemIds) items.delete(id);
      for (const id of plan.blobIds) blobs.delete(id);
    },
    async clearOthers(ownerId, now = Date.now()) {
      const plan = planForeignPurge(
        {
          items: [...items.values()],
          packs: [...packs.values()],
          metaKeys: [...meta.keys()],
          blobs: [...blobs.values()],
        },
        ownerId,
        now,
        foreignUnsentDaysOf(meta.get(META.foreignUnsentMaxDays)),
      );
      for (const id of plan.itemIds) items.delete(id);
      for (const p of plan.packs) packs.delete(packKey(p.ownerId, p.inspectionId));
      for (const k of plan.metaKeys) meta.delete(k);
      for (const id of plan.blobIds) blobs.delete(id);
    },
  };
}
