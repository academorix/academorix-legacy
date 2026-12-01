import { classifySendError, type SendOutcome } from "./outcome.function";
import type { OutboxRepo } from "./repo.function";
import type {
  OutboxDraft,
  OutboxEvent,
  OutboxItem,
  PauseReason,
} from "../../types/outbox/types.type";

/*
 * THE OUTBOX: writes made on the phone, kept in the encrypted store and sent in order when the
 * server can be reached. No React and no device object: the store, the send, the clock, the random
 * numbers and the ids are handed in, so the node tests (and the property tests) drive it as it is.
 *
 *   one key per item   made when the item is made, sent with every attempt: a send that reached the
 *                      server but lost its answer goes again and the server replays the first result
 *   in order           one item on its way at a time, lowest `seq` first. An item whose record has an
 *                      earlier item still waiting (its back-off, or failed) waits too; another
 *                      record's items go past it
 *   back-off           a refusal the server may lift later waits `backoffMs` (doubling, with jitter,
 *                      capped; at least the server's own `retryAfterSeconds`). No network spends no try
 *   pause              a session that ended or a step-up asked for stops everything until `resume()`
 *   restart            the store keeps every item; one left `sending` goes again with its key
 *   sent               an item the server took is forgotten at once, so it can never be sent twice by
 *                      this outbox; only a crash before the store forgot it can send it again, with
 *                      the same key
 */

export interface BackoffPolicy {
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 2_000, maxMs: 5 * 60_000 };

/**
 * The wait before try `attempt + 1` (attempt 1 is the first that failed): `base · 2^(attempt-1)`
 * capped at `max`, then a random point in its upper half, and never less than the server asked for.
 */
export function backoffMs(
  attempt: number,
  random: () => number,
  policy: BackoffPolicy = DEFAULT_BACKOFF,
  retryAfterSeconds?: number,
): number {
  const n = Math.max(1, Math.floor(attempt));
  const ceiling = Math.min(policy.maxMs, policy.baseMs * 2 ** Math.min(n - 1, 30));
  const r = Math.min(Math.max(random(), 0), 1);
  const jittered = Math.round(ceiling / 2 + (r * ceiling) / 2);
  return Math.max(jittered, (retryAfterSeconds ?? 0) * 1000);
}

export interface OutboxDeps {
  repo: OutboxRepo;
  /** Sends one item through the contract. Throws what the call threw. */
  send(item: OutboxItem, signal: AbortSignal): Promise<unknown>;
  now(): number;
  random(): number;
  /** A new id for an item, and a new idempotency key (both unique; the app uses `randomUUID`). */
  newId(): string;
  newKey(): string;
  backoff?: BackoffPolicy;
  classify?: (error: unknown) => SendOutcome;
  onEvent?: (event: OutboxEvent) => void;
}

export interface FlushReport {
  sent: number;
  failed: number;
  retried: number;
  /** Why the flush stopped before everything due was sent. */
  stopped: null | "offline" | "paused" | "disposed" | "storage";
}

export interface OutboxSnapshot {
  ready: boolean;
  items: readonly OutboxItem[];
  /** Items not sent yet (queued, sending or failed). */
  pending: number;
  failed: number;
  paused: PauseReason | null;
  /** The last send found no network; cleared by the next send that reaches the server. */
  offline: boolean;
  sending: boolean;
  nextDueAt: number | null;
}

export interface Outbox {
  init(): Promise<void>;
  enqueue(draft: OutboxDraft): Promise<OutboxItem>;
  /** Sends every item due now, one at a time, in order. One flush runs at a time. */
  flush(): Promise<FlushReport>;
  snapshot(): OutboxSnapshot;
  subscribe(listener: () => void): () => void;
  /** A failed item goes again now, from its first try. */
  retry(id: string): Promise<void>;
  /** Removes an item that is not on its way (the official chose to drop it). */
  discard(id: string): Promise<void>;
  /** The session is back or the step-up is done. */
  resume(): void;
  /** Stops a send on its way; the outbox does nothing more. */
  dispose(): void;
}

/** The record's first waiting item is its head: only a head may be sent. */
function pickNext(items: readonly OutboxItem[], now: number): OutboxItem | null {
  const blocked = new Set<string>();
  for (const item of items) {
    if (blocked.has(item.recordKey)) continue;
    if (item.state === "failed" || item.nextAttemptAt > now) {
      blocked.add(item.recordKey);
      continue;
    }
    return item;
  }
  return null;
}

function nextDue(items: readonly OutboxItem[]): number | null {
  const seen = new Set<string>();
  let at: number | null = null;
  for (const item of items) {
    if (seen.has(item.recordKey)) continue;
    seen.add(item.recordKey);
    if (item.state === "failed") continue;
    at = at === null ? item.nextAttemptAt : Math.min(at, item.nextAttemptAt);
  }
  return at;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  const classify = deps.classify ?? classifySendError;
  const policy = deps.backoff ?? DEFAULT_BACKOFF;
  let items: OutboxItem[] = [];
  let ready = false;
  let disposed = false;
  let paused: PauseReason | null = null;
  let offline = false;
  let inFlight: string | null = null;
  let running: Promise<FlushReport> | null = null;
  const controller = new AbortController();
  const listeners = new Set<() => void>();
  let cached: OutboxSnapshot | null = null;

  const emit = () => {
    for (const l of listeners) l();
  };
  const tell = (event: OutboxEvent) => deps.onEvent?.(event);

  const replace = (next: OutboxItem) => {
    items = items.map((i) => (i.id === next.id ? next : i));
  };
  const forget = (id: string) => {
    items = items.filter((i) => i.id !== id);
  };

  async function sendOne(item: OutboxItem): Promise<SendOutcome | { kind: "sent" }> {
    const sending: OutboxItem = { ...item, state: "sending" };
    // On its way in the store first: a crash from here sends it again with the same key.
    await deps.repo.update(sending);
    replace(sending);
    inFlight = item.id;
    emit();
    try {
      await deps.send(sending, controller.signal);
      return { kind: "sent" };
    } catch (error) {
      return classify(error);
    } finally {
      inFlight = null;
    }
  }

  async function settle(
    item: OutboxItem,
    outcome: SendOutcome | { kind: "sent" },
    report: FlushReport,
  ): Promise<FlushReport["stopped"]> {
    const now = deps.now();
    switch (outcome.kind) {
      case "sent":
      case "done": {
        // Forgotten in memory before the store: this outbox never sends it again.
        forget(item.id);
        offline = false;
        report.sent += 1;
        tell({ type: "sent", id: item.id, call: item.call, recordKey: item.recordKey });
        await deps.repo.remove(item.id);
        return null;
      }
      case "offline": {
        const back: OutboxItem = { ...item, state: "queued" };
        replace(back);
        offline = true;
        tell({ type: "offline" });
        await deps.repo.update(back);
        return "offline";
      }
      case "retry": {
        const attempts = item.attempts + 1;
        const back: OutboxItem = {
          ...item,
          state: "queued",
          attempts,
          nextAttemptAt: now + backoffMs(attempts, deps.random, policy, outcome.retryAfterSeconds),
          lastError: outcome.reason,
        };
        replace(back);
        offline = false;
        report.retried += 1;
        await deps.repo.update(back);
        return null;
      }
      case "pause": {
        const back: OutboxItem = { ...item, state: "queued" };
        replace(back);
        paused = outcome.why;
        tell({ type: "paused", why: outcome.why });
        await deps.repo.update(back);
        return "paused";
      }
      case "final": {
        const failed: OutboxItem = {
          ...item,
          state: "failed",
          attempts: item.attempts + 1,
          lastError: outcome.reason,
        };
        replace(failed);
        offline = false;
        report.failed += 1;
        tell({ type: "failed", id: item.id, reason: outcome.reason });
        await deps.repo.update(failed);
        return null;
      }
      case "cancelled": {
        const back: OutboxItem = { ...item, state: "queued" };
        replace(back);
        await deps.repo.update(back);
        return "disposed";
      }
    }
  }

  async function run(): Promise<FlushReport> {
    const report: FlushReport = { sent: 0, failed: 0, retried: 0, stopped: null };
    try {
      for (;;) {
        if (disposed) {
          report.stopped = "disposed";
          break;
        }
        if (paused) {
          report.stopped = "paused";
          break;
        }
        const next = pickNext(items, deps.now());
        if (!next) break;
        const outcome = await sendOne(next);
        const stop = await settle(next, outcome, report);
        emit();
        if (stop) {
          report.stopped = stop;
          break;
        }
      }
    } catch {
      // The store did not take a change: stop here; what it holds is sent again next time, by key.
      report.stopped = "storage";
      tell({ type: "storage_error" });
    }
    emit();
    return report;
  }

  return {
    async init() {
      await deps.repo.requeueInterrupted();
      items = await deps.repo.list();
      ready = true;
      emit();
    },

    async enqueue(draft) {
      if (!ready) throw new Error("The outbox is not open yet.");
      const stored = await deps.repo.insert({
        id: deps.newId(),
        recordKey: draft.recordKey,
        call: draft.call,
        input: draft.input,
        idempotencyKey: deps.newKey(),
        state: "queued",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
        createdAt: deps.now(),
      });
      items = [...items, stored].sort((a, b) => a.seq - b.seq);
      emit();
      return stored;
    },

    flush() {
      if (!ready || disposed) {
        const idle: FlushReport = {
          sent: 0,
          failed: 0,
          retried: 0,
          stopped: disposed ? "disposed" : null,
        };
        return Promise.resolve(idle);
      }
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    },

    snapshot() {
      const sending = inFlight !== null;
      // The same object while nothing changed: a screen reads it through useSyncExternalStore.
      if (
        cached &&
        cached.items === items &&
        cached.ready === ready &&
        cached.paused === paused &&
        cached.offline === offline &&
        cached.sending === sending
      )
        return cached;
      cached = {
        ready,
        items,
        pending: items.length,
        failed: items.filter((i) => i.state === "failed").length,
        paused,
        offline,
        sending,
        nextDueAt: nextDue(items),
      };
      return cached;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async retry(id) {
      const item = items.find((i) => i.id === id);
      if (!item || item.state !== "failed") return;
      const again: OutboxItem = {
        ...item,
        state: "queued",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
      };
      await deps.repo.update(again);
      replace(again);
      emit();
    },

    async discard(id) {
      if (inFlight === id) throw new Error("The item is on its way and cannot be discarded now.");
      if (!items.some((i) => i.id === id)) return;
      await deps.repo.remove(id);
      forget(id);
      emit();
    },

    resume() {
      paused = null;
      emit();
    },

    dispose() {
      disposed = true;
      controller.abort();
      listeners.clear();
    },
  };
}
