/**
 * Purpose: `electLeader(name, options)`, which joins this tab to the named leader election and returns its
 *          `LeaderElection`: exactly one tab of the browser leads at a time (the desk scanner listens in that tab
 *          only), and when it closes or resigns another takes over.
 * Boundary: picks the method (Web Locks, else the BroadcastChannel heartbeat, else memory) unless `options.method`
 *           names one, and keeps the leader flag in a small signal. Joining is immediate; leading happens when the
 *           method grants it. `resign` leaves for good: a later election needs a new call.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (tab leader election: one tab owns the devices); ADR 0052 (copied from Stackra
 *                     `@stackra/coordinator` `core/functions/elect-leader.function.ts`; a local signal instead of
 *                     `@stackra/state`, whole milliseconds instead of `Duration`, see NOTICE).
 */
import type { ElectLeaderOptions, LeaderElection } from "./coordinator.types";
import { detectElectionMethod } from "./detect-election-method.function";
import { electByBroadcastChannel } from "./elect-by-broadcast-channel.function";
import { electByWebLocks } from "./elect-by-web-locks.function";
import { electInMemory } from "./elect-in-memory.function";
import { ElectionMethod } from "./election-method.constant";
import { leaderSignal } from "./leader-signal.function";

/** The BroadcastChannel heartbeat when none is given. */
const DEFAULT_HEARTBEAT_MS = 1000;

/**
 * Joins the named election.
 *
 * @throws RangeError when `name` is empty or `heartbeatMs` is not a whole number of at least 1.
 * @example
 * const election = electLeader("peripherals.devices");
 * election.isLeader.subscribe((leads) => (leads ? listen() : stopListening()));
 * window.addEventListener("pagehide", () => election.resign());
 */
export function electLeader(name: string, options: ElectLeaderOptions = {}): LeaderElection {
  if (name === "") throw new RangeError("A leader election needs a name");
  const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 1)
    throw new RangeError("A heartbeat is a whole number of milliseconds, at least 1");
  const method = options.method ?? detectElectionMethod(globalThis);
  const isLeader = leaderSignal();
  const leave =
    method === ElectionMethod.WebLocks
      ? electByWebLocks(name, isLeader, options.locks ?? globalThis.navigator.locks)
      : method === ElectionMethod.BroadcastChannel
        ? electByBroadcastChannel(
            name,
            isLeader,
            heartbeatMs,
            options.openChannel ?? ((channelName) => new BroadcastChannel(channelName)),
          )
        : electInMemory(name, isLeader);
  const rejecters = new Set<() => void>();
  let resigned = false;

  return Object.freeze({
    name,
    method,
    isLeader: Object.freeze({ get: isLeader.get, subscribe: isLeader.subscribe }),
    whenLeader: () =>
      new Promise<void>((resolve, reject) => {
        if (resigned) {
          reject(new Error(`Resigned from the "${name}" election`));
          return;
        }
        if (isLeader.get()) {
          resolve();
          return;
        }
        const stop = isLeader.subscribe((leads) => {
          if (!leads) return;
          stop();
          rejecters.delete(rejecter);
          resolve();
        });
        const rejecter = (): void => {
          stop();
          reject(new Error(`Resigned from the "${name}" election before leading`));
        };
        rejecters.add(rejecter);
      }),
    resign: () => {
      if (resigned) return;
      resigned = true;
      leave();
      isLeader.set(false);
      for (const rejecter of rejecters) rejecter();
      rejecters.clear();
    },
  });
}
