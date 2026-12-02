import {
  indexedKeyPerson,
  keysOfOthers,
  localKeyPerson,
  type ProductLocalStores,
} from "@academorix/domain";

/*
 * What a product app keeps in this browser belongs to one person and one academy and never leaves it
 * (`PRODUCT_LOCAL_STORES`, by name only: ADR 0079, ACA-2653 R2). A person who signs in on a device where somebody
 * else used the product must not meet that person's drafts or tracing pictures: the product purges them at boot,
 * before it renders anything that reads them (ui.md 5k). The same person's data for any academy stays (two tabs on
 * two academies are allowed), and a session that merely expires keeps the drafts (the person's only copy of unsaved
 * work). The rules of whose a key is are the domain's; this is the storage side, shared by every product app.
 *
 * Every access is guarded: storage that is missing, blocked or full means there is nothing to purge.
 */

type DraftStorage = Pick<Storage, "length" | "key" | "removeItem">;

/** Removes the drafts of anybody but `userId` from localStorage; returns how many went. */
export function purgeOthersDrafts(
  stores: ProductLocalStores,
  userId: string | null | undefined,
  store: DraftStorage | null = browserStorage(),
): number {
  if (!store) return 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k?.startsWith(`${stores.localStoragePrefix}.`)) keys.push(k);
    }
    const doomed = keysOfOthers(keys, userId, (k) => localKeyPerson(stores, k));
    for (const k of doomed) store.removeItem(k);
    return doomed.length;
  } catch {
    return 0;
  }
}

/** Removes the tracing pictures of anybody but `userId` from IndexedDB; quiet when there is no store. */
export async function purgeOthersUnderlays(
  stores: ProductLocalStores,
  userId: string | null | undefined,
  factory: IDBFactory | null = browserIndexedDb(),
): Promise<number> {
  if (!factory) return 0;
  const { name, store } = stores.indexedDb;
  try {
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const req = factory.open(name);
      // Boot never creates the database: an absent one has nothing to purge.
      req.onupgradeneeded = () => req.transaction?.abort();
      req.onsuccess = () => resolve(req.result);
      // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB request, as the IDB API documents
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
    if (!db) return 0;
    try {
      if (!db.objectStoreNames.contains(store)) return 0;
      const keys = await request<IDBValidKey[]>(db, store, "readonly", (s) => s.getAllKeys());
      const doomed = keysOfOthers(
        keys.filter((k): k is string => typeof k === "string"),
        userId,
        indexedKeyPerson,
      );
      for (const k of doomed) await request(db, store, "readwrite", (s) => s.delete(k));
      return doomed.length;
    } finally {
      db.close();
    }
  } catch {
    return 0;
  }
}

/** Both stores, at boot: whatever another person left goes before the first render of a screen that reads it. */
export async function purgeOthersLocalStores(
  stores: ProductLocalStores,
  userId: string | null | undefined,
): Promise<void> {
  purgeOthersDrafts(stores, userId);
  await purgeOthersUnderlays(stores, userId);
}

function request<T>(
  db: IDBDatabase,
  store: string,
  mode: IDBTransactionMode,
  make: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = make(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB transaction, as the IDB API documents
    tx.onerror = () => reject(tx.error);
    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB transaction, as the IDB API documents
    tx.onabort = () => reject(tx.error);
  });
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function browserIndexedDb(): IDBFactory | null {
  try {
    return typeof indexedDB === "undefined" ? null : indexedDB;
  } catch {
    return null;
  }
}
