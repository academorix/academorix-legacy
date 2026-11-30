/*
 * The session lock's state in the page, shared by every tab of the app (ui.md "Lock screen
 * (console and Ops)"). No React here, so it is tested on its own with a fake channel.
 *
 * The server is the authority (a locked session is refused everything but unlocking, signing out
 * and reading the session). This store only makes the page follow at once:
 *
 *   lock(reason)       the person pressed Lock (or ⌘L), or the idle timer fired: locked here, told
 *                      to every other tab of this session, and to the server (`lockOnServer`)
 *   markLocked()       the server said so (a refused request, a re-read): locked here and elsewhere
 *   markUnlocked()     the server accepted the second factor: unlocked here and in every tab of this
 *                      session; the requests refused while locked are sent again (`waitForUnlock`)
 *   followServer(b)    the server's own read of this session: locked follows `true` at once, and
 *                      `false` too, unless this page has just locked and the server may not know yet
 *   setSession(id)     the session this page runs (ACA-2901): a different session starts unlocked
 *   reset()            sign-out (or the session ended): unlocked, no session, nothing held
 *   noteActivity()     someone is using this tab: the other tabs' idle timers wait too (throttled)
 *
 * Tabs talk over one BroadcastChannel per origin. Every message names the session it is about, and
 * a tab acts only on messages of its own session (ACA-2901: a tab still holding a signed-out
 * session's lock must never lock the tabs of the new session). A tab that does not know its
 * session yet neither tells nor hears the others; the server still refuses a locked session. A
 * browser without a channel still locks the tab it is in, and the server still refuses the others.
 */

/** Why this page locked: the person asked (Lock, ⌘L) or the idle timer fired. */
export type LockReason = "manual" | "idle";

/** Every message names the session (Better Auth session id) it is about. */
export type LockMessage =
  | { type: "lock"; session: string }
  | { type: "unlock"; session: string }
  | { type: "activity"; at: number; session: string };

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

/**
 * Only these shapes are acted on; anything else on the channel is ignored, a message without a
 * session among them (an older page's).
 */
export function lockMessageOf(data: unknown): LockMessage | null {
  if (data === null || typeof data !== "object") return null;
  const session: unknown = Reflect.get(data, "session");
  if (typeof session !== "string" || session === "") return null;
  const type: unknown = Reflect.get(data, "type");
  if (type === "lock" || type === "unlock") return { type, session };
  const at: unknown = Reflect.get(data, "at");
  if (type === "activity" && typeof at === "number" && Number.isFinite(at))
    return { type, at, session };
  return null;
}

/** Activity is told to the other tabs at most this often. */
export const ACTIVITY_BROADCAST_MS = 15_000;

/**
 * For this long after the page locks, the server's "not locked" is not followed: a read that set
 * off before the lock reached the server would otherwise open the page again. A later read decides.
 */
export const LOCK_SETTLE_MS = 5_000;

export interface SessionLockStore {
  locked(): boolean;
  /** The session this page runs, as the app last said (null: not known, or signed out). */
  session(): string | null;
  /** Called after every change of `locked()`. */
  subscribe(listener: () => void): () => void;
  lock(reason: LockReason): void;
  markLocked(): void;
  markUnlocked(): void;
  /**
   * The server's read of this session (`locked` of the session-lock or support read). `true` locks
   * like `markLocked`; `false` unlocks THIS tab only (each tab reads the server itself), except
   * while a lock from this tab is still on its way to the server or within `LOCK_SETTLE_MS` of the
   * page locking.
   */
  followServer(locked: boolean): void;
  /**
   * The session this page now runs. A DIFFERENT session than the one known starts unlocked (the
   * old session's held requests are given up); the first one learned keeps the page as it is (a
   * locked session read before its id arrived stays locked). `null` is `reset()`.
   */
  setSession(sessionId: string | null): void;
  /** Sign-out, or the session ended: unlocked, no session, held requests given up. */
  reset(): void;
  /** Resolves true once unlocked here or in another tab; false when the session ends or the store is disposed. */
  waitForUnlock(): Promise<boolean>;
  noteActivity(at?: number): void;
  /** Activity in another tab of this session (its time). */
  onRemoteActivity(listener: (at: number) => void): () => void;
  /**
   * The server call a lock made in THIS tab sends (the app binds its mutation hook from React, so
   * the write carries its idempotency key); null unbinds it. Unbound, the page still locks.
   */
  bindServer(fn: ((reason: LockReason) => Promise<unknown> | void) | null): void;
  dispose(): void;
}

/**
 * One page's lock store (the app keeps one per page, `lib/session-lock.ts` / `lib/backend.ts`).
 * Starts unlocked, with the session in `opts.sessionId` (or none until `setSession`).
 */
export function createSessionLock(
  opts: {
    channel?: LockChannel | null;
    /** Tell the server (POST …/lock). Its failure leaves the page locked: the safe side. */
    lockOnServer?: (reason: LockReason) => Promise<unknown> | void;
    now?: () => number;
    /** The session this page runs, when known at creation. */
    sessionId?: string | null;
  } = {},
): SessionLockStore {
  const channel = opts.channel ?? null;
  const now = opts.now ?? Date.now;
  let server = opts.lockOnServer ?? null;
  let sessionId = opts.sessionId ?? null;
  let isLocked = false;
  let lockedAt = Number.NEGATIVE_INFINITY;
  // Locks from this tab still on their way to the server.
  let inFlight = 0;
  let lastBroadcast = Number.NEGATIVE_INFINITY;
  const listeners = new Set<() => void>();
  const activity = new Set<(at: number) => void>();
  let waiters: ((v: boolean) => void)[] = [];

  const release = (value: boolean) => {
    const w = waiters;
    waiters = [];
    for (const resolve of w) resolve(value);
  };
  const set = (next: boolean) => {
    if (next === isLocked) return;
    isLocked = next;
    if (next) lockedAt = now();
    else release(true);
    for (const l of listeners) l();
  };
  /** A session ended or changed: what was held for the old one is given up, the page opens. */
  const startOver = (next: string | null) => {
    sessionId = next;
    lockedAt = Number.NEGATIVE_INFINITY;
    lastBroadcast = Number.NEGATIVE_INFINITY;
    release(false);
    set(false);
  };
  const post = (m: { type: "lock" } | { type: "unlock" } | { type: "activity"; at: number }) => {
    // A tab that does not know its session tells nobody (the others could be another session).
    if (sessionId === null) return;
    try {
      channel?.postMessage({ ...m, session: sessionId });
    } catch {
      /* a closed channel: this tab still follows */
    }
  };
  const onMessage = (e: { data: unknown }) => {
    const m = lockMessageOf(e.data);
    // Another session's tab (or one whose session this tab doesn't know): not ours to follow.
    if (!m || sessionId === null || m.session !== sessionId) return;
    if (m.type === "lock") set(true);
    else if (m.type === "unlock") set(false);
    else for (const l of activity) l(m.at);
  };
  channel?.addEventListener("message", onMessage);

  const markLocked = () => {
    if (isLocked) return;
    set(true);
    post({ type: "lock" });
  };

  return {
    locked: () => isLocked,
    session: () => sessionId,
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
        const call = server?.(reason);
        if (call === undefined) return;
        inFlight += 1;
        void Promise.resolve(call)
          .catch(() => undefined)
          .finally(() => {
            inFlight -= 1;
          });
      } catch {
        /* the page stays locked; the next refused request says the same */
      }
    },
    markLocked,
    markUnlocked() {
      set(false);
      post({ type: "unlock" });
    },
    followServer(locked) {
      if (locked) return markLocked();
      if (!isLocked || inFlight > 0 || now() - lockedAt < LOCK_SETTLE_MS) return;
      set(false);
    },
    setSession(next) {
      if (next === null) return startOver(null);
      if (next === sessionId) return;
      if (sessionId === null) {
        sessionId = next;
        return;
      }
      startOver(next);
    },
    reset() {
      startOver(null);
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
      release(false);
      listeners.clear();
      activity.clear();
    },
  };
}

/**
 * A signed-in page that does not know its session yet (its start-up answer came from another tab,
 * or the session began on a page that signs in by itself, such as sign-up) reads it once, so its
 * lock messages name it (ACA-2901). A failed read leaves the store as it is: the server still
 * refuses a locked session, and the page simply does not hear the other tabs until it knows.
 *
 * @param store - the page's lock store
 * @param read - the identity client's session read (`identity.session()`)
 */
export async function learnLockSession(
  store: SessionLockStore,
  read: () => Promise<{ sessionId: string } | null>,
): Promise<void> {
  if (store.session() !== null) return;
  try {
    const session = await read();
    if (session && store.session() === null) store.setSession(session.sessionId);
  } catch {
    /* not known yet; the next sign-in names it */
  }
}
