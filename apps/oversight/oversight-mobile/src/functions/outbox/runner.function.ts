import type { Outbox } from "./outbox.function";

/*
 * When the outbox sends: at once when something is added or the network comes back, when the next
 * item's wait is over, and, while the last send found no network, on a probe that waits longer each
 * time (3 s doubling to a minute) in case the phone's own word about the network is wrong; the same
 * after the store refused a change. Paused (a session to sign in again, a step-up) it waits for
 * `kick()` after `resume()`.
 *
 * Timers and the network are handed in (`src/functions/device/network.function.ts` on the phone, fakes in the tests).
 */

export interface Timers {
  /** Runs `fn` after `ms`; answers the cancel. */
  set(fn: () => void, ms: number): () => void;
}

export interface NetworkWatch {
  /** `false` only when the phone is sure it has no network; `true` or unknown otherwise. */
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export const PROBE_BASE_MS = 3_000;
export const PROBE_MAX_MS = 60_000;

export interface OutboxRunner {
  /** Something changed (an item added, a retry, a resume): send what is due. */
  kick(): void;
  stop(): void;
}

export function startOutboxRunner(
  outbox: Outbox,
  deps: { timers: Timers; network: NetworkWatch; now: () => number },
): OutboxRunner {
  let stopped = false;
  let cancelTimer: (() => void) | null = null;
  let probes = 0;

  const clear = () => {
    cancelTimer?.();
    cancelTimer = null;
  };

  const schedule = (stoppedFor: string | null) => {
    clear();
    if (stopped) return;
    if (stoppedFor === "offline" || stoppedFor === "storage") {
      probes += 1;
      const wait = Math.min(PROBE_MAX_MS, PROBE_BASE_MS * 2 ** Math.min(probes - 1, 10));
      cancelTimer = deps.timers.set(kick, wait);
      return;
    }
    probes = 0;
    if (stoppedFor === "paused" || stoppedFor === "disposed") return;
    const due = outbox.snapshot().nextDueAt;
    if (due === null) return;
    cancelTimer = deps.timers.set(kick, Math.max(0, due - deps.now()));
  };

  function kick() {
    if (stopped) return;
    if (!deps.network.isOnline()) {
      clear();
      return;
    }
    void outbox.flush().then(
      (report) => schedule(report.stopped),
      () => schedule(null),
    );
  }

  const unsubscribe = deps.network.subscribe((online) => {
    if (online) {
      probes = 0;
      kick();
    }
  });

  kick();
  return {
    kick,
    stop() {
      stopped = true;
      clear();
      unsubscribe();
    },
  };
}
