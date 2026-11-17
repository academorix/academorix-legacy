/*
 * The one line between "a write failed or was replayed" and the words the app says about it, with no
 * React (the node test runs this file as it is).
 *
 *   failed(error)    the app's mutation cache calls it for every refused write, before the screen's own
 *                    `onError` runs
 *   replayed()       the transport's response observer calls it when the server answers a write with
 *                    `Idempotency-Replayed: true` (the same intent was sent twice and done once)
 *
 * `FailureHost` (mounted once, inside the providers) listens: it says the failures every screen says
 * the same way (no connection, wait and try again, not available) and "Already done" for a replay, then
 * hushes the toasts for a moment (`hush`), so the screen's own "Saved" or "That did not work" for the
 * same press does not contradict it. `notify` asks `isHushed` before it raises a toast.
 */

export type Hush = "error" | "success";

export interface FailureBus {
  failed(error: unknown): void;
  replayed(): void;
  onFailed(listener: (error: unknown) => void): () => void;
  onReplayed(listener: () => void): () => void;
  /** Keeps the toasts of this kind quiet for `ms` from now. */
  hush(kind: Hush, ms?: number): void;
  isHushed(kind: Hush): boolean;
}

/** The screen's callbacks run a moment after the cache's; this is the room they get to stay quiet. */
export const HUSH_MS = 1500;

export function createFailureBus(now: () => number = Date.now): FailureBus {
  const failedListeners = new Set<(error: unknown) => void>();
  const replayedListeners = new Set<() => void>();
  const until: Record<Hush, number> = { error: 0, success: 0 };
  return {
    failed(error) {
      for (const listener of failedListeners) listener(error);
    },
    replayed() {
      for (const listener of replayedListeners) listener();
    },
    onFailed(listener) {
      failedListeners.add(listener);
      return () => void failedListeners.delete(listener);
    },
    onReplayed(listener) {
      replayedListeners.add(listener);
      return () => void replayedListeners.delete(listener);
    },
    hush(kind, ms = HUSH_MS) {
      until[kind] = Math.max(until[kind], now() + ms);
    },
    isHushed(kind) {
      return now() < until[kind];
    },
  };
}

/** The app's bus. */
export const failureBus: FailureBus = createFailureBus();
