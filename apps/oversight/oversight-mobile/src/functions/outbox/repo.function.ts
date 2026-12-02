import { int, text, textOrNull, type SqlDriver, type SqlRow } from "../data/sql.function";
import type { Json, JsonObject, OutboxItem, OutboxState } from "../../types/outbox/types.type";

/*
 * The outbox in the encrypted store (`outbox` table of `src/functions/data/migrations.function.ts`). The order number
 * comes from a counter in `meta`, so it only grows, across restarts and when the table is empty.
 */

const SEQ_KEY = "outbox_seq";
const STATES: readonly OutboxState[] = ["queued", "sending", "failed"];

export interface OutboxRepo {
  /** Every item, in `seq` order. */
  list(): Promise<OutboxItem[]>;
  /** Stores a new item and gives it the next order number. */
  insert(item: Omit<OutboxItem, "seq">): Promise<OutboxItem>;
  update(item: OutboxItem): Promise<void>;
  remove(id: string): Promise<void>;
  /** Items left `sending` by an app that stopped go back to `queued` (their key makes a resend harmless). */
  requeueInterrupted(): Promise<number>;
}

const isJsonObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value) && isJson(value);

function isJson(value: unknown): value is Json {
  if (value === null) return true;
  if (typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  if (typeof value === "object") return Object.values(value).every(isJson);
  return false;
}

export class OutboxRowError extends Error {
  constructor(id: string, what: string) {
    super(`Outbox item ${id}: ${what}.`);
    this.name = "OutboxRowError";
  }
}

function itemOf(row: SqlRow): OutboxItem {
  const id = text(row, "id");
  const state = STATES.find((s) => s === text(row, "state"));
  if (!state) throw new OutboxRowError(id, "unknown state");
  const parsed: unknown = JSON.parse(text(row, "input"));
  if (!isJsonObject(parsed)) throw new OutboxRowError(id, "the input is not an object");
  return {
    id,
    seq: int(row, "seq"),
    recordKey: text(row, "record_key"),
    call: text(row, "call"),
    input: parsed,
    idempotencyKey: text(row, "idempotency_key"),
    state,
    attempts: int(row, "attempts"),
    nextAttemptAt: int(row, "next_attempt_at"),
    lastError: textOrNull(row, "last_error"),
    createdAt: int(row, "created_at"),
  };
}

export function createOutboxRepo(db: SqlDriver): OutboxRepo {
  return {
    async list() {
      return (await db.all("SELECT * FROM outbox ORDER BY seq")).map(itemOf);
    },

    async insert(draft) {
      if (!isJsonObject(draft.input)) throw new OutboxRowError(draft.id, "the input is not JSON");
      let seq = 0;
      await db.transaction(async (tx) => {
        const rows = await tx.all("SELECT value FROM meta WHERE key = ?", [SEQ_KEY]);
        const first = rows[0];
        seq = (first ? Number(text(first, "value")) : 0) + 1;
        await tx.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
          SEQ_KEY,
          String(seq),
        ]);
        await tx.run(
          `INSERT INTO outbox (id, seq, record_key, call, input, idempotency_key, state, attempts,
             next_attempt_at, last_error, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            draft.id,
            seq,
            draft.recordKey,
            draft.call,
            JSON.stringify(draft.input),
            draft.idempotencyKey,
            draft.state,
            draft.attempts,
            draft.nextAttemptAt,
            draft.lastError,
            draft.createdAt,
          ],
        );
      });
      return { ...draft, seq };
    },

    async update(item) {
      await db.run(
        "UPDATE outbox SET state = ?, attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?",
        [item.state, item.attempts, item.nextAttemptAt, item.lastError, item.id],
      );
    },

    async remove(id) {
      await db.run("DELETE FROM outbox WHERE id = ?", [id]);
    },

    async requeueInterrupted() {
      const result = await db.run("UPDATE outbox SET state = 'queued' WHERE state = 'sending'");
      return result.changes;
    },
  };
}
