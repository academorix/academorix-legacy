import { describe, expect, it } from "vitest";

import {
  createQueueStorage,
  createSqliteQueueStorage,
  type KvDatabase,
  type LegacyStorage,
} from "../queue-storage.function";

function fakeDb(): KvDatabase & { rows: Map<string, string>; created: number } {
  const rows = new Map<string, string>();
  const db = {
    rows,
    created: 0,
    execAsync: (sql: string) => {
      if (sql.startsWith("CREATE TABLE")) db.created += 1;
      return Promise.resolve();
    },
    getFirstAsync: <T>(_sql: string, key: string) => {
      const value = rows.get(key);
      return Promise.resolve((value === undefined ? null : { value }) as T | null);
    },
    runAsync: (_sql: string, key: string, value: string) => {
      rows.set(key, value);
      return Promise.resolve();
    },
  };
  return db;
}

function fakeLegacy(
  seed: Record<string, string> = {},
): LegacyStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k) => Promise.resolve(data.get(k) ?? null),
    setItem: (k, v) => {
      data.set(k, v);
      return Promise.resolve();
    },
    removeItem: (k) => {
      data.delete(k);
      return Promise.resolve();
    },
  };
}

const KEY = "academorix.mutation-queue.v1";

describe("createSqliteQueueStorage", () => {
  it("round-trips a value and creates the table once", async () => {
    const db = fakeDb();
    const s = createSqliteQueueStorage(db, fakeLegacy());
    await s.setItem(KEY, "[1]");
    await s.setItem(KEY, "[2]");
    expect(await s.getItem(KEY)).toBe("[2]");
    expect(db.created).toBe(1);
  });

  it("returns null when neither store has the key", async () => {
    expect(await createSqliteQueueStorage(fakeDb(), fakeLegacy()).getItem(KEY)).toBeNull();
  });

  it("moves the AsyncStorage queue into SQLite on first read", async () => {
    const db = fakeDb();
    const legacy = fakeLegacy({ [KEY]: '["old"]' });
    const s = createSqliteQueueStorage(db, legacy);
    expect(await s.getItem(KEY)).toBe('["old"]');
    expect(db.rows.get(KEY)).toBe('["old"]');
    expect(legacy.data.has(KEY)).toBe(false);
  });

  it("prefers SQLite over a leftover legacy copy", async () => {
    const db = fakeDb();
    db.rows.set(KEY, '["new"]');
    const legacy = fakeLegacy({ [KEY]: '["old"]' });
    expect(await createSqliteQueueStorage(db, legacy).getItem(KEY)).toBe('["new"]');
  });
});

describe("createQueueStorage", () => {
  it("uses SQLite when the database opens", async () => {
    const db = fakeDb();
    const legacy = fakeLegacy();
    const s = createQueueStorage(() => Promise.resolve(db), legacy);
    await s.setItem(KEY, "[1]");
    expect(db.rows.get(KEY)).toBe("[1]");
    expect(legacy.data.has(KEY)).toBe(false);
  });

  it("falls back to the legacy store when the native module is missing", async () => {
    const legacy = fakeLegacy();
    let opens = 0;
    const s = createQueueStorage(() => {
      opens += 1;
      return Promise.reject(new Error("Cannot find native module 'ExpoSQLite'"));
    }, legacy);
    await s.setItem(KEY, "[1]");
    expect(await s.getItem(KEY)).toBe("[1]");
    expect(legacy.data.get(KEY)).toBe("[1]");
    expect(opens).toBe(1);
  });
});
