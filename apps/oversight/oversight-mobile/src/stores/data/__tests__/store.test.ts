import { existsSync } from "node:fs";

import { afterEach, describe, expect, it } from "vitest";

import {
  CipherKeyError,
  openCipherDatabase,
  type ExpoSqliteDatabase,
} from "../../../functions/data/cipher-driver.function";
import {
  DATABASE_KEY_NAME,
  KeyVaultError,
  loadOrCreateKey,
} from "../../../functions/data/key-vault.function";
import {
  assertContiguous,
  LATEST_VERSION,
  migrate,
  MIGRATIONS,
  MigrationError,
  schemaVersion,
  type Migration,
} from "../../../functions/data/migrations.function";
import { scalar, text } from "../../../functions/data/sql.function";
import { openSecureStore, StoreError, wipeStore } from "../store.store";
import {
  createMemorySecrets,
  createNodeSqliteHost,
  seededRandom,
  type NodeSqliteHost,
} from "../../../functions/data/testing/node-sqlite-host.function";

const hosts: NodeSqliteHost[] = [];
const newHost = (options?: { cipher?: string | null }) => {
  const host = createNodeSqliteHost(options);
  hosts.push(host);
  return host;
};
afterEach(() => {
  for (const h of hosts.splice(0)) h.dispose();
});

const tables = async (db: { all: (sql: string) => Promise<readonly Record<string, unknown>[]> }) =>
  (await db.all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((r) =>
    text(r, "name"),
  );

describe("the schema's steps", () => {
  it("are numbered 1, 2, 3 … with no gap", () => {
    expect(() => assertContiguous(MIGRATIONS)).not.toThrow();
    expect(LATEST_VERSION).toBe(MIGRATIONS.length);
    expect(() =>
      assertContiguous([
        { version: 1, name: "a", statements: [] },
        { version: 3, name: "c", statements: [] },
      ]),
    ).toThrow(MigrationError);
  });

  it("bring a new file to the last step once, and do nothing the second time", async () => {
    const host = newHost();
    const db = await host.open("a".repeat(64));
    expect(await migrate(db)).toEqual({ from: 0, to: LATEST_VERSION });
    expect(await schemaVersion(db)).toBe(LATEST_VERSION);
    expect(await tables(db)).toEqual(["files", "meta", "outbox", "sync_records", "sync_state"]);
    expect(await migrate(db)).toEqual({ from: LATEST_VERSION, to: LATEST_VERSION });
    await db.close();
  });

  it("leave a file at the step before when a step fails, and finish it next time", async () => {
    const host = newHost();
    const db = await host.open("b".repeat(64));
    const broken: Migration[] = [
      ...MIGRATIONS,
      {
        version: MIGRATIONS.length + 1,
        name: "half a step",
        statements: ["CREATE TABLE extra (id TEXT) STRICT", "CREATE TABLE nonsense ("],
      },
    ];
    await expect(migrate(db, broken)).rejects.toThrow();
    expect(await schemaVersion(db)).toBe(MIGRATIONS.length);
    expect(await tables(db)).not.toContain("extra");
    const fixed: Migration[] = [
      ...MIGRATIONS,
      {
        version: MIGRATIONS.length + 1,
        name: "the step, fixed",
        statements: ["CREATE TABLE extra (id TEXT) STRICT"],
      },
    ];
    expect(await migrate(db, fixed)).toEqual({
      from: MIGRATIONS.length,
      to: MIGRATIONS.length + 1,
    });
    expect(await tables(db)).toContain("extra");
    await db.close();
  });

  it("refuse a file written by a newer build", async () => {
    const host = newHost();
    const db = await host.open("c".repeat(64));
    await db.exec("PRAGMA user_version = 99");
    await expect(migrate(db)).rejects.toMatchObject({ code: "too_new" });
    await db.close();
  });
});

describe("the database key", () => {
  it("is made once from 32 random bytes, kept in the keychain and used again", async () => {
    const secrets = createMemorySecrets();
    const first = await loadOrCreateKey(secrets, seededRandom(7));
    expect(first.fresh).toBe(true);
    expect(first.hex).toMatch(/^[0-9a-f]{64}$/);
    expect(secrets.values.get(DATABASE_KEY_NAME)).toBe(first.hex);
    const again = await loadOrCreateKey(secrets, seededRandom(8));
    expect(again).toEqual({ hex: first.hex, fresh: false });
  });

  it("replaces a keychain value that is not a key, and refuses a broken random source", async () => {
    const secrets = createMemorySecrets();
    secrets.values.set(DATABASE_KEY_NAME, "not-a-key");
    const key = await loadOrCreateKey(secrets, seededRandom(3));
    expect(key.fresh).toBe(true);
    await expect(
      loadOrCreateKey(createMemorySecrets(), async (n) => new Uint8Array(n)),
    ).rejects.toThrow(KeyVaultError);
    await expect(
      loadOrCreateKey(createMemorySecrets(), async () => new Uint8Array(8)),
    ).rejects.toThrow(KeyVaultError);
  });

  it("is refused when the keychain does not keep it", async () => {
    const forgetful = {
      get: async () => null,
      set: async () => undefined,
      remove: async () => undefined,
    };
    await expect(loadOrCreateKey(forgetful, seededRandom(2))).rejects.toThrow(KeyVaultError);
  });
});

describe("the encrypted store", () => {
  // Each open draws from its own seed, as a phone's random source never repeats.
  let seed = 10;
  const open = (host: NodeSqliteHost, secrets = createMemorySecrets(), ownerId = "off_a") =>
    openSecureStore({ host, secrets, random: seededRandom((seed += 1)), ownerId });

  it("opens under the keychain's key, at the last step, for its official", async () => {
    const host = newHost();
    const secrets = createMemorySecrets();
    const store = await open(host, secrets);
    expect(store.recovered).toBe("none");
    expect(store.cipher).toContain("4.6.1");
    expect(host.opened).toEqual([secrets.values.get(DATABASE_KEY_NAME)]);
    expect(await schemaVersion(store.db)).toBe(LATEST_VERSION);
    await store.db.run(
      "INSERT INTO sync_state (scope, cursor, pulled_at) VALUES ('phone', 's1.1', 1)",
    );
    await store.close();
    const again = await open(host, secrets);
    expect(again.recovered).toBe("none");
    expect(await scalar(again.db, "SELECT count(*) AS n FROM sync_state", "n")).toBe(1);
    await again.close();
  });

  it("refuses an engine with no cipher and leaves nothing on the phone", async () => {
    const host = newHost({ cipher: null });
    const refused = open(host);
    await expect(refused).rejects.toBeInstanceOf(StoreError);
    await expect(open(host)).rejects.toMatchObject({ code: "no_cipher" });
    expect(existsSync(host.path)).toBe(false);
  });

  it("starts again when the key cannot read the file", async () => {
    const host = newHost();
    const secrets = createMemorySecrets();
    const store = await open(host, secrets);
    await store.db.run("INSERT INTO meta (key, value) VALUES ('marker', 'kept')");
    await store.close();
    // The keychain lost the key and holds another one (a restored phone, a reinstall).
    secrets.values.set(DATABASE_KEY_NAME, "d".repeat(64));
    const again = await open(host, secrets);
    expect(again.recovered).toBe("unreadable");
    expect(await again.db.all("SELECT value FROM meta WHERE key = 'marker'")).toEqual([]);
    expect(secrets.values.get(DATABASE_KEY_NAME)).not.toBe("d".repeat(64));
    await again.close();
  });

  it("starts again when a newer build wrote the file", async () => {
    const host = newHost();
    const secrets = createMemorySecrets();
    const store = await open(host, secrets);
    await store.db.exec("PRAGMA user_version = 42");
    await store.close();
    const again = await open(host, secrets);
    expect(again.recovered).toBe("too_new");
    expect(await schemaVersion(again.db)).toBe(LATEST_VERSION);
    await again.close();
  });

  it("is one official's: another official's file is deleted with its key", async () => {
    const host = newHost();
    const secrets = createMemorySecrets();
    const mine = await open(host, secrets, "off_a");
    await mine.db.run(
      "INSERT INTO sync_state (scope, cursor, pulled_at) VALUES ('phone', 's1.9', 1)",
    );
    const firstKey = secrets.values.get(DATABASE_KEY_NAME);
    await mine.close();
    const theirs = await open(host, secrets, "off_b");
    expect(theirs.recovered).toBe("other_owner");
    expect(await scalar(theirs.db, "SELECT count(*) AS n FROM sync_state", "n")).toBe(0);
    expect(secrets.values.get(DATABASE_KEY_NAME)).not.toBe(firstKey);
    await theirs.close();
  });

  it("is wiped at sign-out: the file and the key are gone, the next one is new", async () => {
    const host = newHost();
    const secrets = createMemorySecrets();
    const store = await open(host, secrets);
    const key = secrets.values.get(DATABASE_KEY_NAME);
    await store.close();
    await wipeStore(host, secrets);
    expect(existsSync(host.path)).toBe(false);
    expect(secrets.values.has(DATABASE_KEY_NAME)).toBe(false);
    const next = await open(host, secrets);
    expect(secrets.values.get(DATABASE_KEY_NAME)).not.toBe(key);
    await next.close();
  });
});

describe("SQLCipher through expo-sqlite", () => {
  function fakeModule(cipher: string) {
    const statements: string[] = [];
    let closed = 0;
    const db: ExpoSqliteDatabase = {
      execAsync: async (sql) => {
        statements.push(sql);
      },
      runAsync: async (sql) => {
        statements.push(sql);
        return { changes: 1 };
      },
      getAllAsync: async (sql) => {
        statements.push(sql);
        return [];
      },
      withExclusiveTransactionAsync: async (task) => task(db),
      closeAsync: async () => {
        closed += 1;
      },
    };
    const withCipher: ExpoSqliteDatabase = {
      ...db,
      getAllAsync: async (sql, params) => {
        if (sql === "PRAGMA cipher_version") {
          statements.push(sql);
          return cipher ? [{ cipher_version: cipher }] : [];
        }
        return db.getAllAsync(sql, params);
      },
    };
    return {
      statements,
      closed: () => closed,
      module: {
        openDatabaseAsync: async () => withCipher,
        deleteDatabaseAsync: async () => undefined,
      },
    };
  }

  it("gives the raw key as the connection's first statement", async () => {
    const fake = fakeModule("4.6.1 community");
    const db = await openCipherDatabase(fake.module, "oversight.db", "e".repeat(64));
    await db.all("SELECT 1");
    expect(fake.statements[0]).toBe(`PRAGMA key = "x'${"e".repeat(64)}'";`);
    expect(await db.cipherVersion()).toBe("4.6.1 community");
  });

  it("answers no cipher for plain SQLite, and never puts anything but hex in the key", async () => {
    const plain = fakeModule("");
    const db = await openCipherDatabase(plain.module, "oversight.db", "f".repeat(64));
    expect(await db.cipherVersion()).toBeNull();
    const fake = fakeModule("4.6.1");
    for (const bad of ["E".repeat(64), "f".repeat(63), `${"f".repeat(60)}'; --`, ""])
      await expect(openCipherDatabase(fake.module, "oversight.db", bad)).rejects.toBeInstanceOf(
        CipherKeyError,
      );
    expect(fake.statements).toEqual([]);
  });
});
