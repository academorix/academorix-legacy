/**
 * Purpose: `electInMemory(name, isLeader)`, the last fallback, for a realm with neither Web Locks nor BroadcastChannel
 *          (and for tests): the participants of one name in this realm queue up, the first leads, and the next leads
 *          when it leaves. `MEMORY_ELECTIONS` holds the queues.
 * Boundary: one realm only; it cannot see other tabs. Sets `isLeader` to `true` for each new head of the queue; the
 *           caller sets it to `false` after calling the returned leave function. A queue is removed when its last
 *           participant leaves.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (copied from Stackra `@stackra/coordinator`
 *                     `core/functions/elect-in-memory.function.ts` and `core/constants/memory-elections.constant.ts`,
 *                     see NOTICE).
 */
import type { LeaderFlag } from "./coordinator.types";

/** Each in-memory election's participants (their leader flags), first joined first. */
export const MEMORY_ELECTIONS = new Map<string, LeaderFlag[]>();

/**
 * Joins the in-memory election; returns the function that leaves it.
 *
 * @example
 * const leave = electInMemory("peripherals.devices", flag);
 */
export function electInMemory(name: string, isLeader: LeaderFlag): () => void {
  const queue = MEMORY_ELECTIONS.get(name) ?? [];
  MEMORY_ELECTIONS.set(name, queue);
  queue.push(isLeader);
  queue[0]?.set(true);
  return () => {
    const index = queue.indexOf(isLeader);
    if (index === -1) return;
    queue.splice(index, 1);
    if (queue.length === 0) MEMORY_ELECTIONS.delete(name);
    else queue[0]?.set(true);
  };
}
