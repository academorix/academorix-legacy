import type { Change, ChangeFeed, ListChangesQuery } from "@academorix/oversight-api";

import type { Timers } from "../outbox/runner.function";

/*
 * What changed on the server, behind one interface: the change feed polled at the pace the server
 * asks (`createPollingRealtime`, over `listChanges`; a stream later behind the same shape) and a
 * fake the tests and the demo use (`createFakeRealtime`). A change names a kind and the reads it
 * makes stale, never a record. A push (`push.ts`) only pokes the poller: the feed stays the one
 * source of what changed.
 */

export interface RealtimeBatch {
  changes: readonly Change[];
  /** The feed lost its place: every read is stale. */
  reset: boolean;
}

export interface Realtime {
  start(): void;
  stop(): void;
  /** Ask now (a push arrived, the app came to the front). */
  poke(): void;
  subscribe(listener: (batch: RealtimeBatch) => void): () => void;
}

export const REALTIME_ERROR_BASE_MS = 5_000;
export const REALTIME_ERROR_MAX_MS = 60_000;

export function createPollingRealtime(deps: {
  listChanges: (query?: ListChangesQuery) => Promise<ChangeFeed>;
  timers: Timers;
}): Realtime {
  const listeners = new Set<(batch: RealtimeBatch) => void>();
  let running = false;
  let cursor: string | undefined;
  let cancel: (() => void) | null = null;
  let inFlight = false;
  let again = false;
  let errors = 0;

  const later = (ms: number) => {
    cancel?.();
    cancel = deps.timers.set(() => void poll(), ms);
  };

  async function poll(): Promise<void> {
    if (!running) return;
    if (inFlight) {
      again = true;
      return;
    }
    inFlight = true;
    cancel?.();
    cancel = null;
    try {
      const feed = await deps.listChanges(cursor === undefined ? {} : { sinceCursor: cursor });
      errors = 0;
      cursor = feed.cursor;
      if (feed.changes.length > 0 || feed.reset)
        for (const l of listeners) l({ changes: feed.changes, reset: feed.reset });
      if (running) later(feed.hasMore ? 0 : Math.max(1, feed.retryAfterSeconds) * 1000);
    } catch {
      errors += 1;
      if (running)
        later(
          Math.min(REALTIME_ERROR_MAX_MS, REALTIME_ERROR_BASE_MS * 2 ** Math.min(errors - 1, 10)),
        );
    } finally {
      inFlight = false;
      if (again && running) {
        again = false;
        void poll();
      }
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      void poll();
    },
    stop() {
      running = false;
      cancel?.();
      cancel = null;
    },
    poke() {
      void poll();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface FakeRealtime extends Realtime {
  emit(batch: RealtimeBatch): void;
  readonly pokes: number;
  readonly running: boolean;
}

/** Changes for the tests and the demo, handed in by `emit`. */
export function createFakeRealtime(): FakeRealtime {
  const listeners = new Set<(batch: RealtimeBatch) => void>();
  let running = false;
  let pokes = 0;
  return {
    start() {
      running = true;
    },
    stop() {
      running = false;
    },
    poke() {
      pokes += 1;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(batch) {
      if (running) for (const l of listeners) l(batch);
    },
    get pokes() {
      return pokes;
    },
    get running() {
      return running;
    },
  };
}
