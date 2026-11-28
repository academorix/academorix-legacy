import { int, text, textOrNull, type SqlDriver, type SqlRow } from "../data/sql";
import type { JsonObject } from "../outbox/types";

/*
 * THE VISIT JOURNAL (M2, ACA-1329): what the inspector did on a visit on this phone, in the order
 * they did it, kept in the encrypted store beside the outbox. The outbox forgets an item once the
 * server has it; the journal keeps it, so the visit's screen reads the same with a signal or
 * without one, before a write is sent and after.
 *
 * - One row per action (arrival, an answer, a finding, a quick note, the close), numbered per visit.
 *   The number is the device's own sequence of the visit: an answer sends it as `seq`, so a newer
 *   answer of an item always has the higher number.
 * - A row names the outbox item that carries it (`outbox_id`). Discarding the item deletes the row:
 *   what the server never got is not shown as done.
 * - A visit the phone no longer keeps (`syncPull` removed it: closed, given to someone else, out of
 *   the window) and with nothing waiting is forgotten (`prune`). Sign-out deletes the whole store.
 *
 * Pure SQL over the driver: runs in node against Node's SQLite (lib/inspect/inspect.test.ts).
 */

export const JOURNAL_KINDS = ["start", "answer", "finding", "note", "close"] as const;
export type JournalKind = (typeof JOURNAL_KINDS)[number];

export interface JournalEntry {
  inspectionId: string;
  /** 1 for the visit's first action on this phone. */
  seq: number;
  kind: JournalKind;
  /** The pack item an answer or a finding is on. */
  itemKey: string | null;
  body: JsonObject;
  /** The outbox item that carries it; `null` until it is linked. */
  outboxId: string | null;
  /** When it was done on the phone (ms). */
  at: number;
}

export interface JournalDraft {
  kind: JournalKind;
  itemKey: string | null;
  body: JsonObject;
}

/** A plain object of JSON values (what a row's body and an outbox input are). */
export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A value made JSON: what is kept is exactly what a reload reads back. */
export function jsonObjectOf(value: object): JsonObject {
  const parsed: unknown = JSON.parse(JSON.stringify(value));
  if (!isJsonObject(parsed)) throw new Error("Expected an object.");
  return parsed;
}

const kindOf = (value: string): JournalKind => {
  const kind = JOURNAL_KINDS.find((k) => k === value);
  if (!kind) throw new Error("A journal row of an unknown kind.");
  return kind;
};

function entryOf(row: SqlRow): JournalEntry {
  const body: unknown = JSON.parse(text(row, "body"));
  if (!isJsonObject(body)) throw new Error("A journal row whose body is not an object.");
  return {
    inspectionId: text(row, "inspection_id"),
    seq: int(row, "seq"),
    kind: kindOf(text(row, "kind")),
    itemKey: textOrNull(row, "item_key"),
    body,
    outboxId: textOrNull(row, "outbox_id"),
    at: int(row, "at"),
  };
}

export interface VisitJournal {
  /** The visit's rows, oldest first. */
  list(inspectionId: string): Promise<JournalEntry[]>;
  /** Appends a row with the visit's next number. */
  append(inspectionId: string, draft: JournalDraft, at: number): Promise<JournalEntry>;
  linkOutbox(inspectionId: string, seq: number, outboxId: string): Promise<void>;
  remove(inspectionId: string, seq: number): Promise<void>;
  /** Deletes the row an outbox item carried (the item was discarded). Answers how many went. */
  removeByOutbox(outboxId: string): Promise<number>;
  /** The visits with rows on this phone. */
  visits(): Promise<string[]>;
  /** Forgets every visit not in `keep`. Answers how many rows went. */
  prune(keep: ReadonlySet<string>): Promise<number>;
}

export function createVisitJournal(db: SqlDriver): VisitJournal {
  const journal: VisitJournal = {
    async list(inspectionId) {
      const rows = await db.all(
        "SELECT * FROM visit_journal WHERE inspection_id = ? ORDER BY seq",
        [inspectionId],
      );
      return rows.map(entryOf);
    },

    async append(inspectionId, draft, at) {
      let seq = 0;
      await db.transaction(async (tx) => {
        const rows = await tx.all(
          "SELECT coalesce(max(seq), 0) + 1 AS n FROM visit_journal WHERE inspection_id = ?",
          [inspectionId],
        );
        const first = rows[0];
        seq = first ? int(first, "n") : 1;
        await tx.run(
          `INSERT INTO visit_journal (inspection_id, seq, kind, item_key, body, outbox_id, at)
           VALUES (?, ?, ?, ?, ?, NULL, ?)`,
          [inspectionId, seq, draft.kind, draft.itemKey, JSON.stringify(draft.body), at],
        );
      });
      return { inspectionId, seq, ...draft, outboxId: null, at };
    },

    async linkOutbox(inspectionId, seq, outboxId) {
      await db.run("UPDATE visit_journal SET outbox_id = ? WHERE inspection_id = ? AND seq = ?", [
        outboxId,
        inspectionId,
        seq,
      ]);
    },

    async remove(inspectionId, seq) {
      await db.run("DELETE FROM visit_journal WHERE inspection_id = ? AND seq = ?", [
        inspectionId,
        seq,
      ]);
    },

    async removeByOutbox(outboxId) {
      const { changes } = await db.run("DELETE FROM visit_journal WHERE outbox_id = ?", [outboxId]);
      return changes;
    },

    async visits() {
      const rows = await db.all(
        "SELECT DISTINCT inspection_id FROM visit_journal ORDER BY inspection_id",
      );
      return rows.map((row) => text(row, "inspection_id"));
    },

    async prune(keep) {
      let removed = 0;
      for (const id of await journal.visits()) {
        if (keep.has(id)) continue;
        const { changes } = await db.run("DELETE FROM visit_journal WHERE inspection_id = ?", [id]);
        removed += changes;
      }
      return removed;
    },
  };
  return journal;
}
