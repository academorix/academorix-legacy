import { kioskIdleState } from "@academorix/domain";
import { useCallback, useEffect, useState } from "react";

import { useConsoleSession } from "../components/console-session/console-session";

/*
 * The desk view's idle sign-out (spec 057 V.28, `frontDesk.kiosk.autoSignOutMinutes`): a
 * reception screen left unused signs itself out. "Use" is a pointer, key, wheel or touch event
 * in any console tab of this browser: every tab notes the time (a timestamp in localStorage,
 * nothing about what was done), so working in a second tab keeps the desk tab signed in.
 */

const KEY = "academorix.console.lastActivity";
const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
/** Other tabs learn of activity at most this late (far below the 1 minute minimum). */
const SHARE_EVERY_MS = 5_000;

let last = Date.now();
let shared = 0;

function share(now: number): void {
  shared = now;
  try {
    window.localStorage.setItem(KEY, String(now));
  } catch {
    // Storage blocked (private window): this tab's own activity still counts.
  }
}

function note(): void {
  last = Date.now();
  if (last - shared >= SHARE_EVERY_MS) share(last);
}

/** Use of the console right now (a button that says "stay signed in"). */
export function noteConsoleActivity(): void {
  last = Date.now();
  share(last);
}

/** When the console was last used in any tab of this browser (never a time in the future). */
export function lastConsoleActivity(now: number = Date.now()): number {
  let other = 0;
  try {
    other = Number(window.localStorage.getItem(KEY)) || 0;
  } catch {
    other = 0;
  }
  return Math.max(last, other <= now ? other : 0);
}

/** Mounted once per signed-in tab: notes this tab's activity for every desk tab. */
export function useConsoleActivityBeacon(): void {
  useEffect(() => {
    for (const e of EVENTS) window.addEventListener(e, note, { capture: true, passive: true });
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, note, { capture: true });
    };
  }, []);
}

export interface DeskIdle {
  /** In the last minute before the sign-out. */
  warning: boolean;
  /** Seconds left while `warning`. */
  seconds: number;
  /** "Stay signed in". */
  stay: () => void;
}

const CALM = { warning: false, seconds: 0 } as const;

/**
 * Signs the console out once the desk view sat unused for `minutes` (while `enabled`).
 * Counted from timestamps, so a throttled background tab or a sleeping laptop still signs out
 * on its next tick or when the tab is shown again.
 */
export function useDeskIdleSignOut(minutes: number, enabled: boolean): DeskIdle {
  const { signOut } = useConsoleSession();
  const [idle, setIdle] = useState<{ warning: boolean; seconds: number }>(CALM);

  useEffect(() => {
    if (!enabled) return;
    let done = false;
    const tick = () => {
      if (done) return;
      const s = kioskIdleState(lastConsoleActivity(), Date.now(), minutes);
      if (s.state === "expired") {
        done = true;
        void signOut();
        return;
      }
      const seconds = Math.ceil(s.remainingMs / 1000);
      setIdle((prev) =>
        s.state === "warning"
          ? prev.warning && prev.seconds === seconds
            ? prev
            : { warning: true, seconds }
          : prev.warning
            ? CALM
            : prev,
      );
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      done = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      setIdle(CALM);
    };
  }, [enabled, minutes, signOut]);

  const stay = useCallback(() => {
    noteConsoleActivity();
    setIdle(CALM);
  }, []);
  return { ...idle, stay };
}
