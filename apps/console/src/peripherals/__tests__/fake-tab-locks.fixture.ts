/**
 * Purpose: `fakeTabLocks()`, a lock manager with the one call the coordinator makes: it grants one holder per name in
 *          request order, hands the lock to the next request when the holder releases it, and rejects a withdrawn
 *          request with an AbortError, as the browser does. `settle()` lets queued grants run.
 * Boundary: test helper only; no browser API.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (tab leader election tests); ported from Stackra's `fakeLocks` in
 *                     `elect-by-web-locks.function.test.ts` (see ../NOTICE).
 */
import type { TabLocks } from "../coordinator";

/** A lock manager and the names it was asked for. */
export function fakeTabLocks(): { readonly locks: TabLocks; readonly requested: string[] } {
  const queues = new Map<string, (() => void)[]>();
  const held = new Set<string>();
  const requested: string[] = [];
  const grantNext = (name: string): void => {
    const run = queues.get(name)?.shift();
    if (run === undefined) held.delete(name);
    else run();
  };
  const locks: TabLocks = {
    request: (name, options, callback) => {
      requested.push(name);
      return new Promise<void>((resolve, reject) => {
        const run = (): void => {
          held.add(name);
          void callback().then(() => {
            resolve();
            grantNext(name);
          });
        };
        options.signal.addEventListener("abort", () => {
          const queue = queues.get(name) ?? [];
          const index = queue.indexOf(run);
          if (index === -1) return;
          queue.splice(index, 1);
          reject(new DOMException("The request was aborted", "AbortError"));
        });
        if (!held.has(name)) {
          run();
          return;
        }
        queues.set(name, [...(queues.get(name) ?? []), run]);
      });
    },
  };
  return { locks, requested };
}

/** Lets pending promise callbacks (lock grants and releases) run. */
export async function settle(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}
