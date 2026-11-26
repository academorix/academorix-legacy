/*
 * One tab sends, the others only show: two tabs of the inspector app share one phone's queue, and the
 * tab that holds the lock for the official is the one that sends. The lock is the browser's own (Web
 * Locks): it is let go when the tab closes or crashes, and the next waiting tab takes it. A send made
 * twice would still be harmless (every item has its idempotency key); the lock only keeps the server
 * from being asked twice. A browser without Web Locks has one leader: every tab (the old behaviour).
 *
 * The tabs tell each other that the store changed (a message on a channel named for the official);
 * the answer is `engine.refresh()`, which reads the rows again and writes nothing, so no message
 * answers a message.
 */

/** What of `navigator.locks` is used; a fake stands in for it in tests. */
export interface LockManagerLike {
  request(
    name: string,
    options: { mode: "exclusive"; signal: AbortSignal },
    callback: () => Promise<void>,
  ): Promise<unknown>;
}

export interface Leader {
  isLeader(): boolean;
  /** Starts waiting for the lock; `onChange(true)` is called when this tab becomes the leader. */
  start(): void;
  /** Lets the lock go (the next tab takes it) and stops waiting. */
  stop(): void;
}

export interface LeaderDeps {
  /** `navigator.locks`; missing means this tab is always the leader. */
  locks: LockManagerLike | undefined;
  name: string;
  onChange: (leader: boolean) => void;
}

export function createLeader({ locks, name, onChange }: LeaderDeps): Leader {
  if (!locks) {
    return { isLeader: () => true, start: () => undefined, stop: () => undefined };
  }
  let leader = false;
  let abort: AbortController | null = null;
  let release: (() => void) | null = null;
  const set = (value: boolean) => {
    if (leader === value) return;
    leader = value;
    onChange(value);
  };
  return {
    isLeader: () => leader,
    start() {
      if (abort) return;
      const mine = new AbortController();
      abort = mine;
      // Waits in the lock's queue until it is this tab's turn; the callback holds it until `stop`.
      locks
        .request(name, { mode: "exclusive", signal: mine.signal }, () => {
          set(true);
          return new Promise<void>((resolve) => {
            release = resolve;
          });
        })
        .catch(() => undefined)
        .finally(() => {
          if (abort === mine) abort = null;
          release = null;
          set(false);
        });
    },
    stop() {
      // Not leading from this moment, before the lock is let go: the next tab must never meet two leaders.
      set(false);
      abort?.abort();
      release?.();
    },
  };
}

/** What of `BroadcastChannel` is used. */
export interface ChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener(type: "message", listener: () => void): void;
  removeEventListener(type: "message", listener: () => void): void;
}

export interface TabSignalDeps {
  channel: ChannelLike | undefined;
  /** Called when another tab changed the store; bursts are joined into one call. */
  onChanged: () => void;
  setTimer?: (fn: () => void, ms: number) => () => void;
  delayMs?: number;
}

export interface TabSignal {
  /** This tab wrote to the store. */
  notify(): void;
  close(): void;
}

export function createTabSignal({
  channel,
  onChanged,
  setTimer = (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
  delayMs = 150,
}: TabSignalDeps): TabSignal {
  if (!channel) return { notify: () => undefined, close: () => undefined };
  let cancel: (() => void) | null = null;
  const heard = () => {
    if (cancel) return;
    cancel = setTimer(() => {
      cancel = null;
      onChanged();
    }, delayMs);
  };
  channel.addEventListener("message", heard);
  return {
    // A BroadcastChannel has no target origin (it never leaves the browser's own origin).
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    notify: () => channel.postMessage("changed"),
    close() {
      cancel?.();
      cancel = null;
      channel.removeEventListener("message", heard);
      channel.close();
    },
  };
}
