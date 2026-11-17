import {
  applyGone,
  countsOf,
  discardItem,
  enqueueDraft,
  markFailed,
  markInterrupted,
  markRetry,
  markSending,
  markSent,
  pickNext,
  purgeSent,
  resetInterrupted,
  retryAll,
  retryItem,
  settle,
  unsentCount,
  type OutboxCounts,
  type OutboxDraft,
  type OutboxItem,
} from "./outbox.ts";
import { classifySendError } from "./outbox-errors.ts";
import type { BlobRecord, OutboxStore } from "./outbox-store.ts";

/*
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

export interface EngineDeps {
  store: OutboxStore;
  ownerId: string;
  persistent?: boolean;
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

export const PROBE_BASE_MS = 3_000;
export const PROBE_MAX_MS = 60_000;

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
  /** Forgets what is on the phone for this owner, only when nothing waits. Answers whether it did. */
  purgeDevice(): Promise<boolean>;
  /** Waits until nothing more can be sent now and every write the engine started has landed (tests, and "Send now"). */
  idle(): Promise<void>;
}

export function createOutboxEngine(deps: EngineDeps): OutboxEngine {
  const now = deps.now ?? Date.now;
  const rng = deps.rng ?? Math.random;
  const browserOnline = deps.browserOnline ?? (() => true);
  const setTimer =
    deps.setTimer ??
    ((fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    });

  let items: readonly OutboxItem[] = [];
  let ready = false;
  let disposed = false;
  let paused: EngineSnapshot["paused"] = null;
  let probeFailed = false;
  let running = false;
  let ignoreWait = false;
  let sendingNow = false;
  let probeAttempts = 0;
  let cancelWake: (() => void) | null = null;
  let cancelProbe: (() => void) | null = null;
  const controller = new AbortController();
  const listeners = new Set<() => void>();
  let idleWaiters: (() => void)[] = [];
  // Writes to the store go one after the other, in the order the changes were made.
  let chain: Promise<void> = Promise.resolve();

  const isOnline = () => browserOnline() && !probeFailed;

  const build = (): EngineSnapshot => ({
    ready,
    ownerId: deps.ownerId,
    items,
    counts: countsOf(items),
    online: isOnline(),
    paused,
    sending: sendingNow,
    nextAttemptAt: nextWake(),
    persistent: deps.persistent ?? true,
  });
  let snapshot = build();

  function nextWake(): number | null {
    let at: number | null = null;
    for (const i of items)
      if (i.state === "queued" && i.nextAttemptAt > now())
        at = at === null ? i.nextAttemptAt : Math.min(at, i.nextAttemptAt);
    return at;
  }

  function emit() {
    snapshot = build();
    for (const l of listeners) l();
  }

  function commit(next: readonly OutboxItem[]) {
    const before = new Map(items.map((i) => [i.id, i]));
    const after = new Map(next.map((i) => [i.id, i]));
    const changed = next.filter((i) => before.get(i.id) !== i);
    const removed = items.filter((i) => !after.has(i.id)).map((i) => i.id);
    items = next;
    if (changed.length || removed.length) {
      chain = chain
        .then(async () => {
          if (changed.length) await deps.store.putItems(changed);
          if (removed.length) {
            await deps.store.deleteItems(removed);
            await deps.store.deleteBlobs(removed);
          }
        })
        .catch(() => deps.onEvent?.({ type: "storage_error" }));
    }
    emit();
  }

  /** Runs a store write after every write made so far, quietly: a failure only tells the screen. */
  function afterWrites(write: () => Promise<void>) {
    chain = chain.then(write).catch(() => deps.onEvent?.({ type: "storage_error" }));
  }

  const settled = () => {
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const w of waiters) w();
  };

  function scheduleWake() {
    cancelWake?.();
    cancelWake = null;
    const at = nextWake();
    if (at === null || disposed) return;
    cancelWake = setTimer(
      () => {
        cancelWake = null;
        void pump();
      },
      Math.max(0, at - now()),
    );
  }

  function goOffline() {
    const was = isOnline();
    probeFailed = true;
    if (was) deps.onEvent?.({ type: "offline" });
    emit();
    scheduleProbe();
  }

  function scheduleProbe() {
    if (cancelProbe || disposed) return;
    probeAttempts += 1;
    const cap = Math.min(PROBE_MAX_MS, PROBE_BASE_MS * 2 ** (probeAttempts - 1));
    const wait = Math.round(cap / 2 + rng() * (cap / 2));
    cancelProbe = setTimer(() => {
      cancelProbe = null;
      void runProbe();
    }, wait);
  }

  async function runProbe() {
    if (disposed) return;
    if (!browserOnline()) {
      // The browser itself is offline: its own event wakes the engine; no call is made.
      scheduleProbe();
      return;
    }
    try {
      await deps.probe();
    } catch {
      scheduleProbe();
      return;
    }
    probeAttempts = 0;
    probeFailed = false;
    deps.onEvent?.({ type: "online" });
    emit();
    void pump();
  }

  async function pump(): Promise<void> {
    if (running || disposed || !ready) return;
    running = true;
    try {
      for (;;) {
        if (disposed || paused !== null || !isOnline()) break;
        const wait = ignoreWait;
        const item = pickNext(items, now(), deps.ownerId, { ignoreWait: wait });
        if (!item) break;
        commit(markSending(items, item.id));
        sendingNow = true;
        emit();
        const started = items.find((i) => i.id === item.id)!;
        let outcome: ReturnType<typeof classifySendError> | null = null;
        let result: SendResult | void = undefined;
        try {
          result = await deps.send(started, items, controller.signal);
        } catch (error) {
          outcome = classifySendError(error, started.kind);
        }
        sendingNow = false;
        if (!outcome || outcome.kind === "done") {
          const patch = result && result.payload ? { payload: result.payload } : {};
          commit(markSent(items, item.id, now(), patch));
          // The bytes go AFTER the 'sent' write, on the same chain: a crash between the two leaves a blob
          // nobody needs (harmless), never an item without its bytes that the server already has.
          if (item.kind === "photo") afterWrites(() => deps.store.deleteBlobs([item.id]));
          const sent = items.find((i) => i.id === item.id);
          if (sent) deps.onEvent?.({ type: "sent", item: sent });
          continue;
        }
        if (outcome.kind === "cancelled") {
          commit(markInterrupted(items, item.id));
          break;
        }
        if (outcome.kind === "pause") {
          commit(markInterrupted(items, item.id));
          paused = outcome.why;
          deps.onEvent?.({ type: "paused", why: outcome.why });
          emit();
          break;
        }
        if (outcome.kind === "retry") {
          if (outcome.offline) {
            // No answer at all: the try is not spent, the whole queue waits for the connection.
            commit(markInterrupted(items, item.id));
            goOffline();
            break;
          }
          commit(
            markRetry(
              items,
              item.id,
              now(),
              {
                reason: outcome.reason,
                ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
                ...(outcome.retryAfterSeconds !== undefined
                  ? { retryAfterSeconds: outcome.retryAfterSeconds }
                  : {}),
              },
              rng,
            ),
          );
          const after = items.find((i) => i.id === item.id);
          if (after?.state === "failed") deps.onEvent?.({ type: "failed", item: after });
          continue;
        }
        commit(
          markFailed(items, item.id, {
            reason: outcome.reason,
            ...(outcome.requestId ? { requestId: outcome.requestId } : {}),
          }),
        );
        const failed = items.find((i) => i.id === item.id);
        if (failed) deps.onEvent?.({ type: "failed", item: failed });
      }
    } finally {
      running = false;
      sendingNow = false;
      ignoreWait = false;
      scheduleWake();
      emit();
      settled();
    }
  }

  return {
    async init() {
      const loaded = await deps.store.load();
      // Another official's packs, day and sent items go when this one signs in (their unsent items stay).
      await deps.store
        .clearOthers(deps.ownerId)
        .catch(() => deps.onEvent?.({ type: "storage_error" }));
      // What was on its way when the page closed goes again: its key makes a second send harmless.
      const mine = loaded.items.filter((i) => i.ownerId === deps.ownerId);
      items = purgeSent(resetInterrupted(mine), now());
      const dropped = mine.filter((i) => !items.some((x) => x.id === i.id)).map((i) => i.id);
      if (dropped.length) {
        await deps.store.deleteItems(dropped);
        await deps.store.deleteBlobs(dropped);
      }
      await deps.store.putItems(items);
      ready = true;
      emit();
      void pump();
    },
    dispose() {
      disposed = true;
      controller.abort();
      cancelWake?.();
      cancelProbe?.();
      listeners.clear();
      settled();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    async enqueue({ drafts, blobs = [] }) {
      // The key is checked first: a press that was already queued (a double press, a press after a reload)
      // stores no bytes at all, so a duplicate leaves nothing behind.
      const seen = new Set(items.filter((i) => i.ownerId === deps.ownerId).map((i) => i.key));
      const fresh = drafts.filter((d) => {
        if (d.ownerId === deps.ownerId && seen.has(d.key)) return false;
        if (d.ownerId === deps.ownerId) seen.add(d.key);
        return true;
      });
      const wanted = new Set(fresh.map((d) => d.id));
      // The bytes are kept first: an item that names a photo is never stored without it.
      for (const blob of blobs) if (wanted.has(blob.id)) await deps.store.putBlob(blob);
      let next: readonly OutboxItem[] = items;
      const out: OutboxItem[] = [];
      for (const draft of drafts) {
        const seq = await deps.store.nextSeq();
        const added = enqueueDraft(next, draft, seq, now());
        next = added.items;
        out.push(added.item);
      }
      commit(next);
      void pump();
      return out.map((i) => items.find((x) => x.id === i.id) ?? i);
    },
    retry(id) {
      commit(retryItem(items, id));
      void pump();
    },
    retryAll() {
      commit(retryAll(items));
      void pump();
    },
    async discard(id) {
      commit(discardItem(items, id));
      void pump();
    },
    sendNow() {
      ignoreWait = true;
      // A person pressing "Send now" also asks again whether the connection is back.
      if (probeFailed && browserOnline()) {
        cancelProbe?.();
        cancelProbe = null;
        void runProbe();
        return;
      }
      void pump();
    },
    resume() {
      paused = null;
      emit();
      void pump();
    },
    browserChanged() {
      if (browserOnline()) {
        probeAttempts = 0;
        probeFailed = false;
        cancelProbe?.();
        cancelProbe = null;
        deps.onEvent?.({ type: "online" });
        emit();
        void pump();
      } else {
        deps.onEvent?.({ type: "offline" });
        emit();
      }
    },
    applySync(gone) {
      if (gone.size === 0) return;
      commit(applyGone(items, gone));
    },
    async purgeDevice() {
      if (unsentCount(items) > 0) return false;
      const ids = items.map((i) => i.id);
      await chain;
      await deps.store.deleteItems(ids);
      await deps.store.deleteBlobs(ids);
      await deps.store.clearOwner(deps.ownerId);
      items = [];
      emit();
      return true;
    },
    idle() {
      const sent = running
        ? new Promise<void>((resolve) => idleWaiters.push(resolve))
        : Promise.resolve();
      // ...and until what was decided is written (the 'sending' mark, a sent photo's bytes going).
      return sent.then(() => chain);
    },
  };
}

/** Re-exported so the host settles a list the same way the engine does. */
export { settle };
