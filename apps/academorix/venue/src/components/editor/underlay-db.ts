import { PRODUCT_LOCAL_STORES } from "@academorix/domain";

/*
 * The browser's own database for the tracing underlay (E3): one small store, one record per venue and person.
 * Everything is wrapped so the page works with IndexedDB missing, blocked (private windows), full or broken:
 * a read then answers nothing, a write answers false, and the underlay simply lives in memory for the visit.
 * Nothing here is sent anywhere.
 */

const { name: DB_NAME, store: STORE } = PRODUCT_LOCAL_STORES.venue.indexedDb;
const DB_VERSION = 1;

let opened: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opened) return opened;
  opened = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        } catch {
          /* the open then fails below */
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        // another tab asks to upgrade or delete: let go of the database, the next call opens it again
        db.onversionchange = () => {
          db.close();
          opened = null;
        };
        // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB object, set as the IDB API documents it
        db.onclose = () => {
          opened = null;
        };
        resolve(db);
      };
      // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB request, set as the IDB API documents it
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }).then((db) => {
    if (!db) opened = null; // try again next time (a blocked open may clear)
    return db;
  });
  return opened;
}

/** Runs one request in one transaction; resolves with its result, or `fail` on any error, abort or quota. */
async function run<T>(
  mode: IDBTransactionMode,
  make: (store: IDBObjectStore) => IDBRequest<T> | void,
  fail: T,
  done?: T,
): Promise<T> {
  try {
    const db = await open();
    if (!db) return fail;
    return await new Promise<T>((resolve) => {
      try {
        const tx = db.transaction(STORE, mode);
        const req = make(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req ? req.result : (done as T));
        // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB transaction, set as the IDB API documents it
        tx.onerror = () => resolve(fail);
        // oxlint-disable-next-line unicorn/prefer-add-event-listener -- one handler per IndexedDB transaction, set as the IDB API documents it
        tx.onabort = () => resolve(fail);
      } catch {
        resolve(fail);
      }
    });
  } catch {
    return fail;
  }
}

/** The stored record for a key, or null (nothing stored, or the store is not available). */
export function loadUnderlay(key: string): Promise<unknown> {
  // IndexedDB answers undefined for a key it does not hold: that is "nothing stored" too
  return run<unknown>("readonly", (s) => s.get(key), null).then((v) => v ?? null);
}

/** Stores a record; false when it could not be kept (no store, quota, an error). */
export function saveUnderlay(key: string, record: unknown): Promise<boolean> {
  return run<boolean>("readwrite", (s) => void s.put(record, key), false, true);
}

/** Removes the stored copy; quiet when there is none or the store is not available. */
export async function deleteUnderlay(key: string): Promise<void> {
  await run<boolean>("readwrite", (s) => void s.delete(key), false, true);
}

/** Every stored key (empty when nothing is stored or the store is not available). */
export async function listUnderlayKeys(): Promise<string[]> {
  const keys = await run<IDBValidKey[]>("readonly", (st) => st.getAllKeys(), []);
  return keys.filter((k): k is string => typeof k === "string");
}

/** Removes every stored picture (sign-out, a change of person). */
export async function clearAllUnderlays(): Promise<void> {
  await run<boolean>("readwrite", (s) => void s.clear(), false, true);
}
