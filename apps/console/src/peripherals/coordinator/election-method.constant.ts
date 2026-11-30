/**
 * Purpose: `ElectionMethod`, how a leader election reaches the other tabs: Web Locks (the browser holds the lock and
 *          frees it when the tab closes), a BroadcastChannel heartbeat (the fallback where Web Locks are missing), or
 *          memory (one JavaScript realm only: tests, an engine with neither API).
 * Boundary: a frozen value plus the type of the same name. `electLeader` picks the first available in this order
 *           unless its `method` option names one; `LeaderElection.method` reports the one in use.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (tab leader election: one tab owns the desk devices); ADR 0052 (copied from
 *                     Stackra `@stackra/coordinator` `core/enums/election-method.enum.ts`, see NOTICE).
 */

/** The ways a leader election reaches the other participants. */
export const ElectionMethod = Object.freeze({
  /** `navigator.locks`: exactly one leader, freed by the browser when the tab goes away. */
  WebLocks: "web_locks",
  /** A `BroadcastChannel` heartbeat: the leader announces itself, the others take over after three missed beats. */
  BroadcastChannel: "broadcast_channel",
  /** One realm only: the first participant of a name leads, the next one leads after it resigns. */
  Memory: "memory",
});

/** One of the codes above. */
export type ElectionMethod = (typeof ElectionMethod)[keyof typeof ElectionMethod];
