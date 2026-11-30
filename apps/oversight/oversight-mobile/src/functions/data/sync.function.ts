import {
  SYNC_RECORD_KINDS,
  type SyncPullAnswer,
  type SyncPullQuery,
  type SyncRecordKind,
  type SyncUpsert,
} from "@academorix/oversight-api";

import { int, text, type SqlDriver, type SqlRunner } from "./sql.function";

/*
 * The records the phone keeps for working without a signal (`syncPull`): pulled as a delta from the
 * last cursor and written to the encrypted store in one transaction per answer, so the store always
 * holds a whole answer or none of it. A `reset` answer replaces everything of these kinds.
 *
 * The record kept is exactly the server's answer for it (`visit`, `pack` or `approval` of the
 * upsert), as JSON; a screen reads it back by kind.
 */

const SCOPE = "phone";
const MAX_ROUNDS = 50;

export interface PullReport {
  upserts: number;
  removals: number;
  reset: boolean;
  rounds: number;
  serverNow: string | null;
}

export interface SyncedRecord {
  kind: SyncRecordKind;
  id: string;
  version: string;
  /** The server's record as it answered it. */
  body: unknown;
  syncedAt: number;
}

const bodyOf = (u: SyncUpsert): unknown =>
  u.kind === "visit" ? u.visit : u.kind === "visit_pack" ? u.pack : u.approval;

async function cursorOf(db: SqlRunner): Promise<string | undefined> {
  const rows = await db.all("SELECT cursor FROM sync_state WHERE scope = ?", [SCOPE]);
  const row = rows[0];
  return row ? text(row, "cursor") : undefined;
}

async function apply(db: SqlDriver, answer: SyncPullAnswer, at: number): Promise<void> {
  await db.transaction(async (tx) => {
    if (answer.reset) await tx.run("DELETE FROM sync_records");
    for (const r of answer.removals)
      await tx.run("DELETE FROM sync_records WHERE kind = ? AND id = ?", [r.kind, r.id]);
    for (const u of answer.upserts)
      await tx.run(
        "INSERT OR REPLACE INTO sync_records (kind, id, version, body, synced_at) VALUES (?, ?, ?, ?, ?)",
        [u.kind, u.id, u.version, JSON.stringify(bodyOf(u)), at],
      );
    await tx.run("INSERT OR REPLACE INTO sync_state (scope, cursor, pulled_at) VALUES (?, ?, ?)", [
      SCOPE,
      answer.cursor,
      at,
    ]);
  });
}

/** Pulls until nothing more waits (at most `MAX_ROUNDS` answers). */
export async function pullChanges(
  db: SqlDriver,
  syncPull: (query?: SyncPullQuery) => Promise<SyncPullAnswer>,
  now: () => number,
): Promise<PullReport> {
  const report: PullReport = { upserts: 0, removals: 0, reset: false, rounds: 0, serverNow: null };
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const sinceCursor = await cursorOf(db);
    const answer = await syncPull(sinceCursor === undefined ? {} : { sinceCursor });
    await apply(db, answer, now());
    report.rounds += 1;
    report.upserts += answer.upserts.length;
    report.removals += answer.removals.length;
    report.reset ||= answer.reset;
    report.serverNow = answer.serverNow;
    if (!answer.hasMore) break;
  }
  return report;
}

/** The records of one kind the phone holds, by id. */
export async function syncedRecords(db: SqlRunner, kind: SyncRecordKind): Promise<SyncedRecord[]> {
  const rows = await db.all(
    "SELECT kind, id, version, body, synced_at FROM sync_records WHERE kind = ? ORDER BY id",
    [kind],
  );
  return rows.map((row) => {
    const k = SYNC_RECORD_KINDS.find((x) => x === text(row, "kind"));
    if (!k) throw new Error("A synced record of an unknown kind.");
    const body: unknown = JSON.parse(text(row, "body"));
    return {
      kind: k,
      id: text(row, "id"),
      version: text(row, "version"),
      body,
      syncedAt: int(row, "synced_at"),
    };
  });
}
