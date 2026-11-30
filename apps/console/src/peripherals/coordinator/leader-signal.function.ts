/**
 * Purpose: `leaderSignal()`, the participant's leader flag with subscribers: the small stand-in for the
 *          `@stackra/state` signal Stackra's coordinator keeps it in.
 * Boundary: holds one boolean; tells subscribers only when the value changes, never with the current value on
 *           subscribing. A subscriber that throws is not caught: the methods' subscribers never throw.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (replaces `signal` of `@stackra/state/react`, which the copy must not
 *                     import; see NOTICE).
 */
import type { LeaderSignal } from "./coordinator.types";

/**
 * A leader flag that starts `false`.
 *
 * @example
 * const isLeader = leaderSignal();
 * const stop = isLeader.subscribe((leads) => console.info(leads));
 * isLeader.set(true); // logs true
 */
export function leaderSignal(): LeaderSignal {
  let value = false;
  const listeners = new Set<(leads: boolean) => void>();
  return {
    get: () => value,
    set: (leads) => {
      if (leads === value) return;
      value = leads;
      for (const listener of listeners) listener(leads);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
