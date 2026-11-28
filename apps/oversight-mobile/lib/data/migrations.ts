import { scalar, type SqlDriver } from "./sql";

/*
 * The store's schema, as numbered steps. The database's `user_version` is the last step applied;
 * opening applies the ones after it, each in its own transaction with its new number, so a step
 * that fails leaves the database at the step before (and the app tries again next launch).
 *
 * - A step is never edited once it has shipped: a change is a new step at the end.
 * - A database at a step this build does not know (written by a newer build, then the app went
 *   back) is not opened: `too_new`. The store forgets it rather than guess (`store.ts`).
 *
 * Tables:
 *   meta         the store's own facts (whose it is)
 *   outbox       writes waiting to be sent, in order, each with its idempotency key
 *   sync_records records kept for working without a signal (`syncPull`), as the server answered them
 *   sync_state   the cursor of the last pull and when it was
 *   files        bytes kept on the phone until sent (a photo of a place), with their SHA-256
 *   visit_journal what the inspector did on a visit on this phone, in order (M2, ACA-1329,
 *                `lib/inspect/journal.ts`); a row names the outbox item that carries it
 */

export interface Migration {
  version: number;
  name: string;
  statements: readonly string[];
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "meta, outbox, sync records, files",
    statements: [
      `CREATE TABLE meta (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      ) STRICT`,
      `CREATE TABLE outbox (
        id TEXT PRIMARY KEY NOT NULL,
        seq INTEGER NOT NULL UNIQUE,
        record_key TEXT NOT NULL,
        call TEXT NOT NULL,
        input TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL CHECK (state IN ('queued', 'sending', 'failed')),
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at INTEGER NOT NULL
      ) STRICT`,
      "CREATE INDEX outbox_record ON outbox (record_key, seq)",
      `CREATE TABLE sync_records (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        version TEXT NOT NULL,
        body TEXT NOT NULL,
        synced_at INTEGER NOT NULL,
        PRIMARY KEY (kind, id)
      ) STRICT`,
      `CREATE TABLE sync_state (
        scope TEXT PRIMARY KEY NOT NULL,
        cursor TEXT NOT NULL,
        pulled_at INTEGER NOT NULL
      ) STRICT`,
      `CREATE TABLE files (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        content_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        bytes BLOB NOT NULL,
        created_at INTEGER NOT NULL
      ) STRICT`,
    ],
  },
  {
    version: 2,
    name: "visit journal",
    statements: [
      `CREATE TABLE visit_journal (
        inspection_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('start', 'answer', 'finding', 'note', 'close')),
        item_key TEXT,
        body TEXT NOT NULL,
        outbox_id TEXT,
        at INTEGER NOT NULL,
        PRIMARY KEY (inspection_id, seq)
      ) STRICT`,
      "CREATE INDEX visit_journal_outbox ON visit_journal (outbox_id)",
    ],
  },
];

export const LATEST_VERSION = MIGRATIONS.reduce((n, m) => Math.max(n, m.version), 0);

export class MigrationError extends Error {
  readonly code: "too_new" | "gap";
  constructor(code: "too_new" | "gap", message: string) {
    super(message);
    this.name = "MigrationError";
    this.code = code;
  }
}

/** The steps are 1, 2, 3 … with no gap and no repeat (checked by the tests and before applying). */
export function assertContiguous(migrations: readonly Migration[]): void {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1)
      throw new MigrationError("gap", `Step ${i + 1} is missing; found ${m.version}.`);
  });
}

export async function schemaVersion(db: SqlDriver): Promise<number> {
  return scalar(db, "PRAGMA user_version", "user_version");
}

/** Applies the steps after the database's own. Answers the version it ends at. */
export async function migrate(
  db: SqlDriver,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<{ from: number; to: number }> {
  assertContiguous(migrations);
  const latest = migrations.length;
  const from = await schemaVersion(db);
  if (from > latest)
    throw new MigrationError(
      "too_new",
      `The store is at step ${from}; this build knows ${latest}.`,
    );
  for (const m of migrations.slice(from)) {
    await db.transaction(async (tx) => {
      for (const statement of m.statements) await tx.exec(statement);
      // An integer of our own list, never input: the pragma takes no parameter.
      await tx.exec(`PRAGMA user_version = ${Math.trunc(m.version)}`);
    });
  }
  return { from, to: latest };
}
