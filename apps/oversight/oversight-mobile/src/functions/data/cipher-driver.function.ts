import type { CipherDriver, SqlRow, SqlRunner, SqlValue } from "./sql.function";

/*
 * SQLCipher through expo-sqlite (`app.json`: the `expo-sqlite` plugin with `useSQLCipher`). The
 * database file is encrypted as a whole (AES-256, page by page): the outbox, the synced records and
 * the files kept on the phone are never written in the clear.
 *
 * - The key is 32 random bytes as hex, given as a raw key (`PRAGMA key = "x'…'"`), the FIRST
 *   statement on the connection: nothing is read or written before it.
 * - `cipherVersion()` asks the engine for its cipher. Plain SQLite answers nothing, and the store
 *   then refuses to open (`store.ts`): a build without SQLCipher never writes a row.
 *
 * The module is handed in (`ExpoSqliteModule`), so this file has no React Native import and its
 * order of statements is tested in node (`store.test.ts`). `src/functions/data/native.function.ts` loads the
 * real one.
 */

/** The part of expo-sqlite's `SQLiteDatabase` the driver uses (a `Transaction` has the same). */
export interface ExpoSqliteDatabase {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync(source: string, params: SqlValue[]): Promise<unknown[]>;
  withExclusiveTransactionAsync(task: (txn: ExpoSqliteDatabase) => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

/** The part of the expo-sqlite module the driver uses. */
export interface ExpoSqliteModule {
  openDatabaseAsync(
    name: string,
    options?: { useNewConnection?: boolean },
  ): Promise<ExpoSqliteDatabase>;
  deleteDatabaseAsync(name: string): Promise<void>;
}

const RAW_KEY = /^[0-9a-f]{64}$/;

export class CipherKeyError extends Error {
  constructor() {
    super("The database key must be 32 bytes as 64 lowercase hex digits.");
    this.name = "CipherKeyError";
  }
}

const isRow = (value: unknown): value is SqlRow =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The engine's rows as records; anything else is an error, never a row. */
function rowsOf(values: readonly unknown[]): SqlRow[] {
  return values.map((value) => {
    if (!isRow(value)) throw new Error("The database answered a row that is not a record.");
    return value;
  });
}

function runnerOf(db: ExpoSqliteDatabase): SqlRunner {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      const result = await db.runAsync(sql, [...params]);
      return { changes: result.changes };
    },
    all: async (sql, params = []) => rowsOf(await db.getAllAsync(sql, [...params])),
  };
}

/** Opens `name` under the raw key `keyHex`. The key is the first statement on the connection. */
export async function openCipherDatabase(
  sqlite: ExpoSqliteModule,
  name: string,
  keyHex: string,
): Promise<CipherDriver> {
  // Checked before it is put into the statement: a key is hex digits and nothing else.
  if (!RAW_KEY.test(keyHex)) throw new CipherKeyError();
  const db = await sqlite.openDatabaseAsync(name, { useNewConnection: true });
  try {
    await db.execAsync(`PRAGMA key = "x'${keyHex}'";`);
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
  return expoDriver(db, async (runner) => {
    const rows = await runner.all("PRAGMA cipher_version");
    const first = rows[0];
    const version = first ? first["cipher_version"] : undefined;
    return typeof version === "string" && version.length > 0 ? version : null;
  });
}

/** The driver over an open expo-sqlite connection; `cipherVersion` says what protects its file. */
export function expoDriver(
  db: ExpoSqliteDatabase,
  cipherVersion: (runner: SqlRunner) => Promise<string | null>,
): CipherDriver {
  const runner = runnerOf(db);
  return {
    ...runner,
    transaction: (task) => db.withExclusiveTransactionAsync((txn) => task(runnerOf(txn))),
    close: () => db.closeAsync(),
    cipherVersion: () => cipherVersion(runner),
  };
}
