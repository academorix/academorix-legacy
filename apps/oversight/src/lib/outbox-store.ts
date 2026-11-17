import type { OutboxItem } from "./outbox.ts";
import { planForeignPurge } from "./outbox-purge.ts";
import type { PackRecord } from "./visit-pack.ts";

/*
 * What the outbox keeps on the phone, as an interface: the items, the photos' bytes, the visit packs and
 * a few small facts (the sequence counter, the last day read, the lock). The browser's implementation is
 * `outbox-idb.ts` (a small typed wrapper over IndexedDB, no library); this file holds the interface and
 * an in-memory one the node test drives the engine with. No React, no browser object.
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
  /** Every item, oldest sequence first, and the last sequence number given. */
  load(): Promise<{ items: OutboxItem[]; seq: number }>;
  /** Writes (inserts or replaces) the items, in one transaction. */
  putItems(items: readonly OutboxItem[]): Promise<void>;
  deleteItems(ids: readonly string[]): Promise<void>;
  /** The next local sequence number: unique and increasing, kept across reloads. */
  nextSeq(): Promise<number>;

  putBlob(record: BlobRecord): Promise<void>;
  getBlob(id: string): Promise<BlobRecord | undefined>;
  deleteBlobs(ids: readonly string[]): Promise<void>;

  putPack(pack: PackRecord): Promise<void>;
  getPack(ownerId: string, inspectionId: string): Promise<PackRecord | undefined>;
  listPacks(ownerId: string): Promise<PackRecord[]>;
  deletePacks(ownerId: string, inspectionIds: readonly string[]): Promise<void>;

  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;

  /** Forgets the owner's packs and facts (and the blobs nothing refers to): the sign-out. Items stay. */
  clearOwner(ownerId: string): Promise<void>;
  /**
   * Another official signs in on this phone: forgets everyone else's packs and facts, their sent items and the
   * bytes nothing refers to (`planForeignPurge`). Their unsent items stay: they are never dropped silently.
   */
  clearOthers(ownerId: string): Promise<void>;
}

/** The keys of the small facts. */
export const META = {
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
export function createMemoryStore(): OutboxStore {
  const items = new Map<string, OutboxItem>();
  const blobs = new Map<string, BlobRecord>();
  const packs = new Map<string, PackRecord>();
  const meta = new Map<string, unknown>();
  let seq = 0;
  const packKey = (o: string, i: string) => `${o}\u0000${i}`;
  return {
    async load() {
      return { items: [...items.values()].sort((a, b) => a.seq - b.seq), seq };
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
    async getBlob(id) {
      return blobs.get(id);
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
      const kept = new Set([...items.values()].map((i) => i.id));
      for (const [id, b] of blobs) if (b.ownerId === ownerId && !kept.has(id)) blobs.delete(id);
    },
    async clearOthers(ownerId) {
      const plan = planForeignPurge(
        {
          items: [...items.values()],
          packs: [...packs.values()],
          metaKeys: [...meta.keys()],
          blobs: [...blobs.values()],
        },
        ownerId,
      );
      for (const id of plan.itemIds) items.delete(id);
      for (const p of plan.packs) packs.delete(packKey(p.ownerId, p.inspectionId));
      for (const k of plan.metaKeys) meta.delete(k);
      for (const id of plan.blobIds) blobs.delete(id);
    },
  };
}
