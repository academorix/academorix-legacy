/*
 * The outbox's records: a write the official made on the phone, kept (in the encrypted store) until
 * the server has it. Types only.
 */

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };
export type JsonObject = { readonly [key: string]: Json };

/**
 * `queued`  waiting for its turn (or for `nextAttemptAt`)
 * `sending` on its way; after a restart it goes again with the same key, which the server replays
 * `failed`  the server refused it for good: the official retries or discards it, and the record's
 *           later items wait behind it
 */
export type OutboxState = "queued" | "sending" | "failed";

export interface OutboxItem {
  id: string;
  /** The order of the whole outbox: a later item has a higher number, across restarts. */
  seq: number;
  /** The record the write is about (`visit:ins_today_4`): its items are sent in `seq` order, one after another. */
  recordKey: string;
  /** The contract's write (`submitItemAnswer`, `recordFinding`, …). */
  call: string;
  /** The call's input without its idempotency key. */
  input: JsonObject;
  /** Made once when the item is made, sent with every attempt: the server applies it once. */
  idempotencyKey: string;
  state: OutboxState;
  /** Attempts that reached the server and failed (a try with no network is not counted). */
  attempts: number;
  /** Not sent before this time (ms). */
  nextAttemptAt: number;
  /** The last refusal's word, for the outbox screen. Never the input. */
  lastError: string | null;
  createdAt: number;
}

/** What a screen hands in. */
export interface OutboxDraft {
  recordKey: string;
  call: string;
  input: JsonObject;
}

export type PauseReason = "session" | "step_up";

export type OutboxEvent =
  | { type: "sent"; id: string; call: string; recordKey: string }
  | { type: "failed"; id: string; reason: string }
  | { type: "paused"; why: PauseReason }
  | { type: "offline" }
  | { type: "storage_error" };
