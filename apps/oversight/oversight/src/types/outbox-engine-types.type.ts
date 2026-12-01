import type { OutboxCounts, OutboxDraft, OutboxItem } from "../functions/outbox.function.ts";
import type { BlobRecord, OutboxStore } from "../functions/outbox-store.function.ts";

/*
 * The outbox engine (`outbox-engine.ts`) in words, and its types.
 *
 * The outbox engine: it owns the list of items (kept in the store on every change), sends them in the
 * order of `outbox.ts` when the phone has a connection, and tells the screen what is going on. No React
 * (a hook reads `getSnapshot` through `useSyncExternalStore`) and no browser object: the store, the call,
 * the probe, the clock, the random numbers and the timers are handed in, so the node test drives it with
 * a memory store and a fake server.
 *
 *   online    the browser says it is online AND no send has failed for lack of an answer since. A send that
 *             gets no answer proves the browser wrong ("lie-fi"): the engine marks itself offline and
 *             asks the server something small (`probe`) after a wait that grows, until it answers
 *   one at a time   a single item is on its way at once: the order is the point
 *   pause     a session that ended, or a step-up the authority asks for, stops the queue without spending
 *             a try; `resume()` (after signing in again) carries on
 *
 * The types of the outbox engine: what a screen reads (`EngineSnapshot`), what the engine
 * tells (`EngineEvent`), what it is handed (`EngineDeps`, `Enqueue`) and what it offers (`OutboxEngine`). Types only.
 */

export interface EngineSnapshot {
  /** The store has been read: before this the screens show their own loading. */
  ready: boolean;
  ownerId: string;
  items: readonly OutboxItem[];
  counts: OutboxCounts;
  /** The browser has a network and the last send reached the server. */
  online: boolean;
  /** The queue is stopped for the person: the session ended, or a second factor is asked for. */
  paused: null | "session" | "step_up";
  /** An item is on its way. */
  sending: boolean;
  /** The next time a waiting item is due (ms), or `null`. */
  nextAttemptAt: number | null;
  /** What is kept survives closing the page. */
  persistent: boolean;
}

export type EngineEvent =
  | { type: "sent"; item: OutboxItem }
  | { type: "failed"; item: OutboxItem }
  | { type: "paused"; why: "session" | "step_up" }
  | { type: "online" }
  | { type: "offline" }
  | { type: "storage_error" };

export interface SendResult {
  /** A change to the item's own payload (the uploaded file of a photo). */
  payload?: OutboxItem["payload"];
}

/** What `purgeDevice` did: see there. */
export type PurgeResult = "purged" | "waiting" | "storage_error";

export interface EngineDeps {
  store: OutboxStore;
  ownerId: string;
  persistent?: boolean;
  /**
   * Which tab sends. Two tabs of one official share one store; only the LEADER sends (`outbox-leader.ts`), the others
   * only enqueue. Absent: this tab always sends (one tab, as before).
   */
  leader?: { isLeader(): boolean };
  /** Called after each write to the store has landed, so the other tabs can read it (`BroadcastChannel`). */
  onWritten?: () => void;
  /** Sends one item through the contract. Throws what the call threw. */
  send(
    item: OutboxItem,
    items: readonly OutboxItem[],
    signal: AbortSignal,
  ): Promise<SendResult | void>;
  /** Asks the server something small. Resolves on ANY answer from it, rejects when it cannot be reached. */
  probe(): Promise<void>;
  now?: () => number;
  rng?: () => number;
  /** The browser's word (`navigator.onLine`). */
  browserOnline?: () => boolean;
  /** Runs `fn` after `ms`; returns the cancel. */
  setTimer?: (fn: () => void, ms: number) => () => void;
  onEvent?: (event: EngineEvent) => void;
}

/** What a screen hands in: the draft without a sequence number, with the photos' bytes beside it. */
export interface Enqueue {
  drafts: readonly OutboxDraft[];
  blobs?: readonly BlobRecord[];
}

export interface OutboxEngine {
  init(): Promise<void>;
  dispose(): void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): EngineSnapshot;
  enqueue(input: Enqueue): Promise<OutboxItem[]>;
  retry(id: string): void;
  retryAll(): void;
  discard(id: string): Promise<void>;
  /** "Send now": the waits are skipped, the order is not. */
  sendNow(): void;
  /** The session is back, or the step-up is done. */
  resume(): void;
  /** The browser's `online` / `offline` event. */
  browserChanged(): void;
  /** The day was read: these visits are cancelled or given to someone else. */
  applySync(gone: ReadonlySet<string>): void;
  /**
   * The store says a write did not reach the device's storage (it keeps what it holds for this page only): the
   * screen is told once (`storage_error`) and the snapshot stops claiming that the queue is kept.
   */
  storageLost(): void;
  /**
   * Forgets what is on the phone for this owner, only when nothing waits. Answers what happened and never rejects:
   * `purged` (the device holds nothing of the owner's queue), `waiting` (something unsent stays; nothing was touched),
   * `storage_error` (the device's storage refused to forget it). On a refusal the screen is told (`storage_error`),
   * the snapshot stops claiming that the queue is kept, and the list stays as it was: every item in it is sent, so
   * nothing goes twice, and a later purge (or the next sign-in's sweep of sent items) tries again.
   */
  purgeDevice(): Promise<PurgeResult>;
  /**
   * Another tab wrote to the store, or this tab became the leader: reads the owner's items again (what this tab is
   * sending stays as it is) and carries on. An item left "sending" by a leader that is gone goes again: its key makes
   * a second send harmless.
   */
  refresh(): Promise<void>;
  /** Waits until nothing more can be sent now and every write the engine started has landed (tests, and "Send now"). */
  idle(): Promise<void>;
}
