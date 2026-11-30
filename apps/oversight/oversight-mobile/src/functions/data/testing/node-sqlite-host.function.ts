import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type { RandomBytes, SecretStore } from "../key-vault.function";
import type { DatabaseHost } from "../../../stores/data/store.store";
import type { CipherDriver, SqlRunner, SqlValue } from "../sql.function";

/*
 * TESTS ONLY (never imported by the app): the store's engine on Node's own SQLite, with a real file
 * on disk, so a test can close the store and open it again as an app restart does.
 *
 * Node's SQLite has no cipher, so the host stands in for SQLCipher's two observable rules: the key
 * given at open is the file's from its first write, and a connection under another key reads
 * nothing ("file is not a database"). `cipher: null` makes it a plain engine, which the store must
 * refuse. What SQLCipher does to the bytes is SQLCipher's; what the store does around it is tested
 * here.
 */

export interface NodeSqliteHost extends DatabaseHost {
  readonly path: string;
  /** Every `open` call's key, in order. */
  readonly opened: readonly string[];
  /** Removes the temporary folder. */
  dispose(): void;
}

const NOT_A_DATABASE = "file is not a database";

function bind(params: readonly SqlValue[]): SQLInputValue[] {
  return params.map((p) => p);
}

function runnerOf(db: DatabaseSync, readable: () => boolean): SqlRunner {
  const guard = () => {
    if (!readable()) throw new Error(NOT_A_DATABASE);
  };
  return {
    exec: async (sql) => {
      guard();
      db.exec(sql);
    },
    run: async (sql, params = []) => {
      guard();
      const result = db.prepare(sql).run(...bind(params));
      return { changes: Number(result.changes) };
    },
    all: async (sql, params = []) => {
      guard();
      return db.prepare(sql).all(...bind(params));
    },
  };
}

export function createNodeSqliteHost(options: { cipher?: string | null } = {}): NodeSqliteHost {
  const dir = mkdtempSync(join(tmpdir(), "oversight-store-"));
  const path = join(dir, "oversight-store.db");
  const keyOfFile: { value: string | null } = { value: null };
  const opened: string[] = [];
  const cipher = options.cipher === undefined ? "4.6.1 community (node test host)" : options.cipher;
  return {
    path,
    opened,
    async open(keyHex) {
      opened.push(keyHex);
      if (!existsSync(path)) keyOfFile.value = null;
      const readable = keyOfFile.value === null || keyOfFile.value === keyHex;
      if (keyOfFile.value === null) keyOfFile.value = keyHex;
      const db = new DatabaseSync(path);
      // The tests restart the app, never the machine: no wait for the disk on every write.
      db.exec("PRAGMA synchronous = OFF");
      let open = true;
      const runner = runnerOf(db, () => readable);
      const driver: CipherDriver = {
        ...runner,
        transaction: async (task) => {
          if (!readable) throw new Error(NOT_A_DATABASE);
          db.exec("BEGIN IMMEDIATE");
          try {
            await task(runner);
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
        },
        close: async () => {
          if (!open) return;
          open = false;
          db.close();
        },
        cipherVersion: async () => cipher,
      };
      return driver;
    },
    async destroy() {
      for (const suffix of ["", "-wal", "-shm", "-journal"])
        rmSync(`${path}${suffix}`, { force: true });
      keyOfFile.value = null;
    },
    dispose() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A keychain in memory, with a record of what was asked of it. */
export function createMemorySecrets(): SecretStore & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    get: async (name) => values.get(name) ?? null,
    set: async (name, value) => {
      values.set(name, value);
    },
    remove: async (name) => {
      values.delete(name);
    },
  };
}

/** Random bytes from a seeded generator: the same seed, the same keys. */
export function seededRandom(seed = 1): RandomBytes {
  let state = seed >>> 0 || 1;
  return async (count) => {
    const out = new Uint8Array(count);
    for (let i = 0; i < count; i += 1) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      out[i] = state & 0xff;
    }
    return out;
  };
}
