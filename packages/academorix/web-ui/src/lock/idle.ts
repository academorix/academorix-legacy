/*
 * The idle lock's timer (ui.md "Lock screen (console and Ops)"): the console after the academy's
 * `security.idleLock.minutes` (15 by default), Ops after 10. The page keeps the time of the last
 * key press, pointer press, wheel or touch, here or in another tab of the app (the lock store
 * carries it across), and locks when that is older than the limit. A laptop that slept is checked
 * as soon as the page is seen again. The clock, the timers and the event source are injected, so it
 * is tested with fakes. For a member session this timer IS the idle lock: the server keeps no idle
 * clock of its own for it and enforces the lock once the page has told it
 * (`POST /identity/me/session-lock`). Only Ops's operator authority has server-side limits too.
 */

/** The events that count as the person using the page. */
export const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/** How often the page compares the clock with the last activity. */
export const IDLE_CHECK_MS = 15_000;

/** Ops locks after 10 minutes (CTO 27 Nov 2026); the console reads its academy's setting. */
export const OPS_IDLE_LOCK_MINUTES = 10;
export const CONSOLE_IDLE_LOCK_MINUTES = 15;

/** Whether the page has sat idle past the limit. An unusable limit reads as `fallback`. */
export function idleExpired(
  lastActivityAt: number,
  now: number,
  minutes: number,
  fallback = CONSOLE_IDLE_LOCK_MINUTES,
): boolean {
  const m = Number.isFinite(minutes) && minutes > 0 ? minutes : fallback;
  return now - lastActivityAt >= m * 60_000;
}

export interface IdleWatchDeps {
  now(): number;
  /** Listen for the person's activity; returns the stop. */
  listen(onActivity: () => void): () => void;
  /** The page became visible again (a laptop woke); returns the stop. */
  onVisible(check: () => void): () => void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/**
 * Start watching. `onIdle` runs once when the limit passes; `noteActivity` is told of every local
 * activity (the store throttles what it tells other tabs); `remoteActivity` feeds other tabs' in.
 * Returns the stop.
 */
export function watchIdle(
  opts: {
    minutes: number;
    onIdle: () => void;
    noteActivity?: (at: number) => void;
    remoteActivity?: (listener: (at: number) => void) => () => void;
  },
  deps: IdleWatchDeps,
): () => void {
  let last = deps.now();
  let fired = false;
  const touch = () => {
    last = deps.now();
    opts.noteActivity?.(last);
  };
  const check = () => {
    if (fired || !idleExpired(last, deps.now(), opts.minutes)) return;
    fired = true;
    opts.onIdle();
  };
  const stopListen = deps.listen(touch);
  const stopVisible = deps.onVisible(check);
  const stopRemote = opts.remoteActivity?.((at) => {
    if (at > last) last = at;
  });
  const timer = deps.setInterval(check, IDLE_CHECK_MS);
  return () => {
    stopListen();
    stopVisible();
    stopRemote?.();
    deps.clearInterval(timer);
  };
}

/** The browser's own wiring of `watchIdle`. */
export function browserIdleDeps(): IdleWatchDeps {
  return {
    now: Date.now,
    listen(onActivity) {
      for (const e of ACTIVITY_EVENTS)
        window.addEventListener(e, onActivity, { passive: true, capture: true });
      return () => {
        for (const e of ACTIVITY_EVENTS)
          window.removeEventListener(e, onActivity, { capture: true });
      };
    },
    onVisible(check) {
      const fn = () => {
        if (document.visibilityState === "visible") check();
      };
      document.addEventListener("visibilitychange", fn);
      return () => document.removeEventListener("visibilitychange", fn);
    },
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (handle) => {
      if (typeof handle === "number") window.clearInterval(handle);
    },
  };
}

/**
 * ⌘L / Ctrl+L (where the browser lets the page have it, and always in the desktop shell) and
 * ⌘⇧L / Ctrl+Shift+L (the web console's chord: the browser keeps Ctrl+L for its address bar).
 */
export function isLockShortcut(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "l";
}
