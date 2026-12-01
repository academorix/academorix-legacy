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
  type OutboxItem,
} from "./outbox.function.ts";
import { classifySendError } from "./outbox-errors.function.ts";

/* The outbox engine: what it does, how it goes offline and pauses, is written in `outbox-engine-types.ts`. */

import type {
  EngineDeps,
  EngineSnapshot,
  OutboxEngine,
  PurgeResult,
  SendResult,
} from "../types/outbox-engine-types.type.ts";

export type * from "../types/outbox-engine-types.type.ts";

export const PROBE_BASE_MS = 3_000;
export const PROBE_MAX_MS = 60_000;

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
  let chain: Promise<void> = Promise.resolve();
  let storageFailed = false;
  /** A write to the store failed: the screen is told, and the snapshot stops claiming that the queue is kept. */
  const storageError = () => {
    storageFailed = true;
    deps.onEvent?.({ type: "storage_error" });
    emit();
  };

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
    // A store that failed to write keeps nothing for certain: the page must stay open (the same notice as no store).
    persistent: (deps.persistent ?? true) && !storageFailed,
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
          deps.onWritten?.();
        })
        .catch(storageError);
    }
    emit();
  }

  /** Runs a store write after every write made so far, quietly: a failure only tells the screen. */
  function afterWrites(write: () => Promise<void>) {
    chain = chain.then(write).catch(storageError);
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
        if (disposed || paused !== null || !isOnline() || deps.leader?.isLeader() === false) break;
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
          // Bytes go after the 'sent' write: a crash between leaves a spare blob, never a missing one.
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
      const loaded = await deps.store.load(deps.ownerId);
      // Another official's data goes at sign-in; their unsent items stay up to `foreignUnsentMaxDays`.
      await deps.store.clearOthers(deps.ownerId, now()).catch(storageError);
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
      const seen = new Set(items.filter((i) => i.ownerId === deps.ownerId).map((i) => i.key));
      const fresh = drafts.filter((d) => {
        if (d.ownerId === deps.ownerId && seen.has(d.key)) return false;
        if (d.ownerId === deps.ownerId) seen.add(d.key);
        return true;
      });
      const wanted = new Set(fresh.map((d) => d.id));
      for (const blob of blobs) if (wanted.has(blob.id)) await deps.store.putBlob(blob);
      const seqs: number[] = [];
      for (let i = 0; i < drafts.length; i += 1) seqs.push(await deps.store.nextSeq());
      let next: readonly OutboxItem[] = items;
      const out: OutboxItem[] = [];
      drafts.forEach((draft, i) => {
        const added = enqueueDraft(next, draft, seqs[i]!, now());
        next = added.items;
        out.push(added.item);
        if (!added.added && added.item.id !== draft.id)
          void deps.store.deleteBlobs([draft.id]).catch(storageError);
      });
      commit(next);
      void pump();
      await chain;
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
    storageLost() {
      if (!storageFailed) storageError();
    },
    async purgeDevice(): Promise<PurgeResult> {
      if (unsentCount(items) > 0) return "waiting";
      const ids = items.map((i) => i.id);
      // After every write made so far, and before any made after it: the purge is one more write on the chain.
      let refused = false;
      const purge = chain
        .then(async () => {
          await deps.store.deleteItems(ids);
          await deps.store.deleteBlobs(ids);
          await deps.store.clearOwner(deps.ownerId);
        })
        .catch(() => {
          refused = true;
        });
      chain = purge;
      await purge;
      if (refused) {
        // The device may still hold some of it: the list stays as it was (all sent, so nothing goes twice).
        storageError();
        return "storage_error";
      }
      items = [];
      emit();
      return "purged";
    },
    async refresh() {
      await chain;
      const mine = (await deps.store.load(deps.ownerId)).items;
      const own = items.filter((i) => i.state === "sending");
      const ids = new Set(own.map((i) => i.id));
      const rows = mine.filter((i) => !ids.has(i.id));
      const read = deps.leader?.isLeader() === false ? rows : resetInterrupted(rows);
      items = settle([...read, ...own].sort((x, y) => x.seq - y.seq));
      emit();
      void pump();
    },
    idle() {
      const sent = running
        ? new Promise<void>((resolve) => idleWaiters.push(resolve))
        : Promise.resolve();
      return sent.then(() => chain);
    },
  };
}

/** Re-exported so the host settles a list the same way the engine does. */
export { settle };
