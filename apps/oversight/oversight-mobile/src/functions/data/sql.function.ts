/*
 * The SQL the data layer speaks, apart from any engine: the app runs it on SQLCipher through
 * expo-sqlite (`cipher-driver.ts`), the tests on Node's own SQLite (`testing/node-sqlite-host.function.ts`). Rows come
 * back as plain records and are read field by field with the readers below, so a column that is not
 * what the code expects is an error, never a wrong value.
 *
 * Pure: no React Native import.
 */

export type SqlValue = string | number | null | Uint8Array;
export type SqlRow = Readonly<Record<string, unknown>>;

/** What a statement inside or outside a transaction can do. */
export interface SqlRunner {
  /** Runs one or more statements with no parameters (schema, pragmas). */
  exec(sql: string): Promise<void>;
  /** Runs one statement; answers how many rows it changed. */
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  /** Runs one query; answers its rows. */
  all(sql: string, params?: readonly SqlValue[]): Promise<readonly SqlRow[]>;
}

export interface SqlDriver extends SqlRunner {
  /**
   * Runs `task` in one exclusive transaction: every statement of the task goes through `tx`, and a
   * task that throws rolls all of them back.
   */
  transaction(task: (tx: SqlRunner) => Promise<void>): Promise<void>;
  close(): Promise<void>;
}

/** A driver over an encrypted file: the cipher it runs, or `null` when the engine is plain SQLite. */
export interface CipherDriver extends SqlDriver {
  cipherVersion(): Promise<string | null>;
}

export class SqlShapeError extends Error {
  constructor(column: string, expected: string) {
    super(`The column ${column} is not ${expected}.`);
    this.name = "SqlShapeError";
  }
}

export function text(row: SqlRow, column: string): string {
  const v = row[column];
  if (typeof v !== "string") throw new SqlShapeError(column, "text");
  return v;
}

export function textOrNull(row: SqlRow, column: string): string | null {
  const v = row[column];
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new SqlShapeError(column, "text or null");
  return v;
}

export function int(row: SqlRow, column: string): number {
  const v = row[column];
  if (typeof v === "bigint") return Number(v);
  if (typeof v !== "number" || !Number.isInteger(v)) throw new SqlShapeError(column, "an integer");
  return v;
}

export function blob(row: SqlRow, column: string): Uint8Array {
  const v = row[column];
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  throw new SqlShapeError(column, "bytes");
}

/** The first row's integer, for `SELECT count(*) AS n` and pragmas. */
export async function scalar(db: SqlRunner, sql: string, column: string): Promise<number> {
  const rows = await db.all(sql);
  const first = rows[0];
  if (!first) throw new SqlShapeError(column, "present");
  return int(first, column);
}
