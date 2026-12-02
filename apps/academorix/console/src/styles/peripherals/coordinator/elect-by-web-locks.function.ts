/**
 * Purpose: `electByWebLocks(name, isLeader, locks)`, the Web Locks method: request the election's exclusive lock and
 *          hold it while leading. The browser grants it to one tab at a time, queues the others, and frees it when the
 *          leading tab closes or crashes, so there is never more than one leader.
 * Boundary: sets `isLeader` to `true` when the lock is granted; the caller sets it back to `false` after calling the
 *           returned leave function, which frees a held lock or withdraws a queued request. A withdrawn request
 *           rejects with an AbortError, which is swallowed; any other rejection is the browser refusing the lock and
 *           is rethrown (the tab then never leads).
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (only the leader tab owns the devices); ADR 0052 (copied from Stackra
 *                     `@stackra/coordinator` `core/functions/elect-by-web-locks.function.ts`; the lock manager is a
 *                     parameter, see NOTICE).
 */
import type { LeaderFlag, TabLocks } from "./coordinator.types";
import { ELECTION_PREFIX } from "./election-prefix.constant";

/**
 * Joins the election through Web Locks; returns the function that leaves it.
 *
 * @example
 * const leave = electByWebLocks("peripherals.devices", flag, navigator.locks);
 */
export function electByWebLocks(name: string, isLeader: LeaderFlag, locks: TabLocks): () => void {
  const abort = new AbortController();
  let release: (() => void) | undefined;
  locks
    .request(
      `${ELECTION_PREFIX}${name}`,
      { signal: abort.signal },
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
          isLeader.set(true);
        }),
    )
    .catch((error: unknown) => {
      if (!abort.signal.aborted) throw error;
    });
  return () => {
    if (release === undefined) abort.abort();
    else release();
  };
}
