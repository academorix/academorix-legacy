import type { OutboxItem } from "./outbox.ts";
import { foreignUnsentDaysOf, planForeignPurge, planOwnerPurge } from "./outbox-purge.ts";
import type { BlobRecord, OutboxStore } from "./outbox-store.ts";
import { createMemoryStore, META } from "./outbox-store.ts";
import type { PackRecord } from "./visit-pack.ts";

/*
 * The outbox's storage in the browser: a small typed wrapper over the IndexedDB API (no library, no
 * dependency). One database, four stores:
 *
 *   items   the outbox items, by id (index `seq`)
 *   blobs   the photos' bytes with their SHA-256, by item id
 *   packs   the visit packs, by owner and visit
 *   meta    small facts (the sequence counter, the last day read, the lock), by key
 *
 * A transaction per call; `nextSeq` is one read-write transaction, so two tabs never give the same number.
 * A browser that refuses IndexedDB (a private window in some browsers) gets the in-memory store and the
 * app says so (`persistent: false`): what waits is kept only while the page is open.
 */

const DB_NAME = "academorix.oversight.inspector";
const DB_VERSION = 1;
const SEQ_KEY = "seq";

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.addEventListener("success", () => resolve(req.result));
    req.addEventListener("error", () => reject(req.error ?? new Error("IndexedDB request failed")));
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.addEventListener("complete", () => resolve());
    tx.addEventListener("error", () =>
      reject(tx.error ?? new Error("IndexedDB transaction failed")),
    );
    tx.addEventListener("abort", () =>
      reject(tx.error ?? new Error("IndexedDB transaction aborted")),
    );
  });

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = factory.open(DB_NAME, DB_VERSION);
    open.addEventListener("upgradeneeded", () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("items"))
        db.createObjectStore("items", { keyPath: "id" }).createIndex("seq", "seq");
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("packs"))
        db.createObjectStore("packs", { keyPath: ["ownerId", "inspectionId"] }).createIndex(
          "owner",
          "ownerId",
        );
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    });
    open.addEventListener("success", () => resolve(open.result));
    open.addEventListener("error", () =>
      reject(open.error ?? new Error("IndexedDB could not be opened")),
    );
    open.addEventListener("blocked", () =>
      reject(new Error("IndexedDB is blocked by another tab")),
    );
  });
}

export interface OpenedStore {
  store: OutboxStore;
  /** Whether what is kept survives closing the page. */
  persistent: boolean;
}

/** Opens the browser's store, or the in-memory one when the browser will not give IndexedDB. */
export async function openOutboxStore(
  factory: IDBFactory | undefined = typeof indexedDB === "undefined" ? undefined : indexedDB,
): Promise<OpenedStore> {
  if (!factory) return { store: createMemoryStore(), persistent: false };
  try {
    const db = await openDatabase(factory);
    // Another tab upgrading the schema closes this connection; the next open starts again.
    db.onversionchange = () => db.close();
    return { store: idbStore(db), persistent: true };
  } catch {
    return { store: createMemoryStore(), persistent: false };
  }
}

function idbStore(db: IDBDatabase): OutboxStore {
  const read = <T>(storeName: string, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    request(run(db.transaction(storeName, "readonly").objectStore(storeName)));

  const write = async (storeName: string, run: (s: IDBObjectStore) => void): Promise<void> => {
    const tx = db.transaction(storeName, "readwrite");
    run(tx.objectStore(storeName));
    await done(tx);
  };

  return {
    async load(ownerId) {
      const all = await read<OutboxItem[]>("items", (s) => s.getAll());
      const items = all.filter((i) => i.ownerId === ownerId);
      const seq = (
        await read<{ key: string; value: number } | undefined>("meta", (s) => s.get(SEQ_KEY))
      )?.value;
      const top = all.reduce((m, i) => Math.max(m, i.seq), 0);
      return { items: items.sort((a, b) => a.seq - b.seq), seq: Math.max(seq ?? 0, top) };
    },
    putItems: (items) =>
      write("items", (s) => {
        for (const item of items) s.put(item);
      }),
    deleteItems: (ids) =>
      write("items", (s) => {
        for (const id of ids) s.delete(id);
      }),
    async nextSeq() {
      const tx = db.transaction(["meta", "items"], "readwrite");
      const meta = tx.objectStore("meta");
      const items = tx.objectStore("items");
      const current =
        ((await request(meta.get(SEQ_KEY))) as { value?: number } | undefined)?.value ?? 0;
      // Never below an item already stored (a cleared counter must not repeat a number).
      const highest = (await request(items.index("seq").openCursor(null, "prev")).then((cursor) =>
        cursor ? (cursor.value as OutboxItem).seq : 0,
      )) as number;
      const next = Math.max(current, highest) + 1;
      meta.put({ key: SEQ_KEY, value: next });
      await done(tx);
      return next;
    },

    putBlob: (record: BlobRecord) =>
      write("blobs", (s) => {
        s.put(record);
      }),
    getBlob: async (id, ownerId) => {
      const found = await read<BlobRecord | undefined>("blobs", (s) => s.get(id));
      return found && found.ownerId === ownerId ? found : undefined;
    },
    deleteBlobs: (ids) =>
      write("blobs", (s) => {
        for (const id of ids) s.delete(id);
      }),

    putPack: (pack: PackRecord) =>
      write("packs", (s) => {
        s.put(pack);
      }),
    getPack: (ownerId, inspectionId) =>
      read<PackRecord | undefined>("packs", (s) => s.get([ownerId, inspectionId])),
    listPacks: (ownerId) =>
      read<PackRecord[]>("packs", (s) => s.index("owner").getAll(IDBKeyRange.only(ownerId))),
    deletePacks: (ownerId, ids) =>
      write("packs", (s) => {
        for (const id of ids) s.delete([ownerId, id]);
      }),

    async getMeta<T>(key: string) {
      const row = await read<{ key: string; value: T } | undefined>("meta", (s) => s.get(key));
      return row?.value;
    },
    setMeta: (key, value) =>
      write("meta", (s) => {
        s.put({ key, value });
      }),
    deleteMeta: (key) =>
      write("meta", (s) => {
        s.delete(key);
      }),

    async clearOwner(ownerId) {
      const tx = db.transaction(["packs", "meta", "blobs", "items"], "readwrite");
      const packs = tx.objectStore("packs");
      const keys = await request(packs.index("owner").getAllKeys(IDBKeyRange.only(ownerId)));
      for (const key of keys) packs.delete(key);
      const meta = tx.objectStore("meta");
      const metaKeys = (await request(meta.getAllKeys())) as string[];
      for (const key of metaKeys) if (key.endsWith(`:${ownerId}`)) meta.delete(key);
      const items = tx.objectStore("items");
      const blobs = tx.objectStore("blobs");
      const plan = planOwnerPurge(
        {
          items: (await request(items.getAll())) as OutboxItem[],
          blobs: (await request(blobs.getAll())) as BlobRecord[],
        },
        ownerId,
      );
      for (const id of plan.itemIds) items.delete(id);
      for (const id of plan.blobIds) blobs.delete(id);
      await done(tx);
    },
    async clearOthers(ownerId, now = Date.now()) {
      const tx = db.transaction(["packs", "meta", "blobs", "items"], "readwrite");
      const items = tx.objectStore("items");
      const packs = tx.objectStore("packs");
      const meta = tx.objectStore("meta");
      const blobs = tx.objectStore("blobs");
      const plan = planForeignPurge(
        {
          items: (await request(items.getAll())) as OutboxItem[],
          packs: (await request(packs.getAll())) as PackRecord[],
          metaKeys: (await request(meta.getAllKeys())) as string[],
          blobs: (await request(blobs.getAll())) as BlobRecord[],
        },
        ownerId,
        now,
        foreignUnsentDaysOf(
          ((await request(meta.get(META.foreignUnsentMaxDays))) as { value?: unknown } | undefined)
            ?.value,
        ),
      );
      for (const id of plan.itemIds) items.delete(id);
      for (const p of plan.packs) packs.delete([p.ownerId, p.inspectionId]);
      for (const key of plan.metaKeys) meta.delete(key);
      for (const id of plan.blobIds) blobs.delete(id);
      await done(tx);
    },
  };
}
