/**
 * Purpose: the coordinator's types: `LeaderFlag` (what a method reads and sets), `LeaderSignal` (the flag plus
 *          subscribers), `ElectionMessage` (what the BroadcastChannel fallback posts), `ElectionChannel` and `TabLocks`
 *          (the slices of `BroadcastChannel` and `navigator.locks` the methods use, so a test hands in its own),
 *          `ElectLeaderOptions` and `LeaderElection`.
 * Boundary: types only. `LeaderElection.isLeader` is the read half of the signal: only the election writes it.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (copied from Stackra `@stackra/coordinator` `core/types/*`; the
 *                     `@stackra/state` signal, `Duration` and the injectable channel and locks are the changes, see
 *                     NOTICE).
 */
import type { ElectionMethod } from "./election-method.constant";

/** The participant's leader flag as a method sees it. */
export interface LeaderFlag {
  /** Whether the participant leads now. */
  get: () => boolean;
  /** Records whether the participant leads. */
  set: (leads: boolean) => void;
}

/** A leader flag that tells its subscribers when it changes. */
export interface LeaderSignal extends LeaderFlag {
  /** Calls `listener` on every change (not with the current value); the returned function stops it. */
  subscribe: (listener: (leads: boolean) => void) => () => void;
}

/** One message on an election's BroadcastChannel. */
export interface ElectionMessage {
  /** `heartbeat`: the sender leads. `resign`: the sender stopped leading. */
  readonly type: "heartbeat" | "resign";
  /** The sender's random participant id; the lowest wins when two lead at once. */
  readonly id: string;
}

/** The part of a `BroadcastChannel` the fallback uses. */
export interface ElectionChannel {
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  postMessage(message: ElectionMessage): void;
  close(): void;
}

/** The part of `navigator.locks` the Web Locks method uses. */
export interface TabLocks {
  request(
    name: string,
    options: { signal: AbortSignal },
    callback: () => Promise<void>,
  ): Promise<unknown>;
}

/** How to run one leader election. */
export interface ElectLeaderOptions {
  /** The method to use; by default Web Locks, else a BroadcastChannel, else memory, whichever exists first. */
  readonly method?: ElectionMethod;
  /**
   * How often a BroadcastChannel leader announces itself, in whole milliseconds; the others take over after three
   * missed beats. Ignored by the other methods. Default 1000.
   */
  readonly heartbeatMs?: number;
  /** The lock manager of the Web Locks method; default `navigator.locks`. */
  readonly locks?: TabLocks;
  /** Opens the fallback's channel; default `new BroadcastChannel(name)`. */
  readonly openChannel?: (name: string) => ElectionChannel;
}

/** One participant in a named leader election. */
export interface LeaderElection {
  /** The election's name; participants with the same name compete. */
  readonly name: string;
  /** How this participant reaches the others. */
  readonly method: ElectionMethod;
  /** `true` while this participant leads. */
  readonly isLeader: Pick<LeaderSignal, "get" | "subscribe">;
  /**
   * Resolves once this participant leads, at once when it already does.
   *
   * @throws Error (as a rejection) when the participant resigns first.
   */
  whenLeader: () => Promise<void>;
  /** Leaves the election for good, handing leadership on when it led; a second call does nothing. */
  resign: () => void;
}
