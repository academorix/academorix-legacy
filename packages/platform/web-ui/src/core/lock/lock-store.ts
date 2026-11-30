/*
 * The session lock's state in the page, shared by every tab of the app (ui.md "Lock screen
 * (console and Ops)"). No React here, so it is tested on its own with a fake channel.
 *
 * The server is the authority (a locked session is refused everything but unlocking, signing out
 * and reading the session). This store only makes the page follow at once:
 *
 *   lock(reason)     the person pressed Lock (or ⌘L), or the idle timer fired: locked here, told
 *                    to every other tab, and to the server (`lockOnServer`)
 *   markLocked()     the server said so (a refused request, a re-read): locked here and elsewhere
 *   markUnlocked()   the server accepted the second factor: unlocked here and in every tab; the
 *                    requests that were refused while locked are sent again (`waitForUnlock`)
 *   noteActivity()   someone is using this tab: the other tabs' idle timers wait too (throttled)
 *
 * Tabs talk over one BroadcastChannel per origin. A browser without one still locks the tab it is
 * in, and the server still refuses the others.
 */

export type LockReason = "manual" | "idle";

export type LockMessage = { type: "lock" } | { type: "unlock" } | { type: "activity"; at: number };

/** The part of BroadcastChannel the store uses (a fake in tests). */
export interface LockChannel {
  postMessage(message: LockMessage): void;
  addEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  close(): void;
}

export const LOCK_CHANNEL_NAME = "academorix-session-lock";

/**
 * The app's channel, or null where the browser has none. Outside a browser (Node runs the apps'
 * tests, and has BroadcastChannel too) an open channel would keep the process alive: it is unref'd.
 */
export function openLockChannel(name = LOCK_CHANNEL_NAME): LockChannel | null {
  if (typeof BroadcastChannel === "undefined") return null;
  const channel = new BroadcastChannel(name);
  const unref: unknown = Reflect.get(channel, "unref");
  if (typeof unref === "function") unref.call(channel);
  return channel;
}

/** Only these shapes are acted on; anything else on the channel is ignored. */
export function lockMessageOf(data: unknown): LockMessage | null {
  if (data === null || typeof data !== "object") return null;
  const type: unknown = Reflect.get(data, "type");
  if (type === "lock" || type === "unlock") return { type };
  const at: unknown = Reflect.get(data, "at");
  if (type === "activity" && typeof at === "number" && Number.isFinite(at)) return { type, at };
  return null;
}

/** Activity is told to the other tabs at most this often. */
export const ACTIVITY_BROADCAST_MS = 15_000;

export interface SessionLockStore {
  locked(): boolean;
  /** Called after every change of `locked()`. */
  subscribe(listener: () => void): () => void;
  lock(reason: LockReason): void;
  markLocked(): void;
  markUnlocked(): void;
  /** Resolves true once unlocked here or in another tab; false when the store is disposed. */
  waitForUnlock(): Promise<boolean>;
  noteActivity(at?: number): void;
  /** Activity in another tab (its time). */
  onRemoteActivity(listener: (at: number) => void): () => void;
  /**
   * The server call a lock made in THIS tab sends (the app binds its mutation hook from React, so
   * the write carries its idempotency key); null unbinds it. Unbound, the page still locks.
   */
  bindServer(fn: ((reason: LockReason) => Promise<unknown> | void) | null): void;
  dispose(): void;
}

export function createSessionLock(
  opts: {
    channel?: LockChannel | null;
    /** Tell the server (POST …/lock). Its failure leaves the page locked: the safe side. */
    lockOnServer?: (reason: LockReason) => Promise<unknown> | void;
    now?: () => number;
  } = {},
): SessionLockStore {
  const channel = opts.channel ?? null;
  const now = opts.now ?? Date.now;
  let server = opts.lockOnServer ?? null;
  let isLocked = false;
  let lastBroadcast = Number.NEGATIVE_INFINITY;
  const listeners = new Set<() => void>();
  const activity = new Set<(at: number) => void>();
  let waiters: ((v: boolean) => void)[] = [];

  const set = (next: boolean) => {
    if (next === isLocked) return;
    isLocked = next;
    if (!next) {
      const w = waiters;
      waiters = [];
      for (const resolve of w) resolve(true);
    }
    for (const l of listeners) l();
  };
  const post = (m: LockMessage) => {
    try {
      channel?.postMessage(m);
    } catch {
      /* a closed channel: this tab still follows */
    }
  };
  const onMessage = (e: { data: unknown }) => {
    const m = lockMessageOf(e.data);
    if (!m) return;
    if (m.type === "lock") set(true);
    else if (m.type === "unlock") set(false);
    else for (const l of activity) l(m.at);
  };
  channel?.addEventListener("message", onMessage);

  return {
    locked: () => isLocked,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    lock(reason) {
      const was = isLocked;
      set(true);
      post({ type: "lock" });
      if (was) return;
      try {
        void Promise.resolve(server?.(reason)).catch(() => undefined);
      } catch {
        /* the page stays locked; the next refused request says the same */
      }
    },
    markLocked() {
      if (isLocked) return;
      set(true);
      post({ type: "lock" });
    },
    markUnlocked() {
      set(false);
      post({ type: "unlock" });
    },
    waitForUnlock() {
      if (!isLocked) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => waiters.push(resolve));
    },
    noteActivity(at = now()) {
      if (isLocked || at - lastBroadcast < ACTIVITY_BROADCAST_MS) return;
      lastBroadcast = at;
      post({ type: "activity", at });
    },
    onRemoteActivity(listener) {
      activity.add(listener);
      return () => {
        activity.delete(listener);
      };
    },
    bindServer(fn) {
      server = fn;
    },
    dispose() {
      channel?.removeEventListener("message", onMessage);
      channel?.close();
      const w = waiters;
      waiters = [];
      for (const resolve of w) resolve(false);
      listeners.clear();
      activity.clear();
    },
  };
}
