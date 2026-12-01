/*
 * Durable storage for the offline mutation queue (BACKLOG 4.10, spec 054 D8): one `kv` table in
 * the device-only SQLite file `academorix-queue.db`. On first read it moves the queue that older
 * builds kept in AsyncStorage into SQLite, so nothing queued before an update is lost.
 *
 * `runtimeVersion` is `appVersion`, so an OTA update can reach a binary built before expo-sqlite
 * was linked: then the native module is missing and the queue stays on AsyncStorage.
 */

import type { QueueStorage } from "./mutation-queue.function";

/** The slice of expo-sqlite's `SQLiteDatabase` this module uses (a fake in tests). */
export interface KvDatabase {
  execAsync(source: string): Promise<void>;
  getFirstAsync<T>(source: string, ...params: string[]): Promise<T | null>;
  runAsync(source: string, ...params: string[]): Promise<unknown>;
}

/** The previous store (AsyncStorage): read once to migrate, then cleared. */
export interface LegacyStorage extends QueueStorage {
  removeItem(key: string): Promise<void>;
}

const CREATE = "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)";

export function createSqliteQueueStorage(db: KvDatabase, legacy: LegacyStorage): QueueStorage {
  let ready: Promise<void> | null = null;
  const ensure = () => (ready ??= db.execAsync(CREATE));

  const write = (key: string, value: string) =>
    db.runAsync("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", key, value);

  return {
    async getItem(key) {
      await ensure();
      const row = await db.getFirstAsync<{ value: string }>(
        "SELECT value FROM kv WHERE key = ?",
        key,
      );
      if (row) return row.value;
      const old = await legacy.getItem(key);
      if (old === null) return null;
      // Copy first, then remove: a crash in between leaves both, and SQLite wins next time.
      await write(key, old);
      await legacy.removeItem(key);
      return old;
    },
    async setItem(key, value) {
      await ensure();
      await write(key, value);
    },
  };
}

/**
 * SQLite when the native module is linked, else the legacy store. Resolved once; a failure to
 * open the database falls back too, so the queue never stops accepting marks.
 */
export function createQueueStorage(
  openDb: () => Promise<KvDatabase>,
  legacy: LegacyStorage,
): QueueStorage {
  let chosen: Promise<QueueStorage> | null = null;
  const pick = () =>
    (chosen ??= openDb().then(
      (db) => createSqliteQueueStorage(db, legacy),
      () => legacy,
    ));
  return {
    getItem: async (key) => (await pick()).getItem(key),
    setItem: async (key, value) => (await pick()).setItem(key, value),
  };
}

/** expo-sqlite, loaded lazily: importing it throws when the binary lacks the native module. */
export async function openQueueDatabase(): Promise<KvDatabase> {
  const sqlite = await import("expo-sqlite");
  return sqlite.openDatabaseAsync("academorix-queue.db");
}
