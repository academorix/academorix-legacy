import { useLockOperatorSession } from "@academorix/api/react";
import { useEffect, useRef } from "react";

import { ACTIVITY_EVENTS, IDLE_CHECK_MS, idleExpired, msUntilExpiry, timerDelay } from "@/lib/idle";

/*
 * The Ops idle lock (the page's half). While the shell is open this keeps the time of the last
 * key press, pointer press, wheel or touch. Past the server's idle timeout it tells the server to
 * lock the session (`POST /identity/me/operator-session/lock`); the session marker is re-read and
 * the shell shows its lock screen, which asks for the second factor. It also re-reads the session
 * when the operator maximum age passes, so the shell signs out then.
 *
 * Presentation only: the server applies both limits to every operator request whatever this does
 * (identity/operator-session.ts). Renders nothing.
 */
export function IdleLock({
  idleMinutes,
  expiresAt,
  onExpiry,
}: {
  idleMinutes: number;
  expiresAt: string | null;
  /** The operator maximum age passed: re-read the session. */
  onExpiry: () => void;
}) {
  const lock = useLockOperatorSession();
  // Set when the effect starts (the shell just opened: that is activity).
  const lastActivity = useRef(0);
  const locking = useRef(false);
  const { mutate } = lock;

  useEffect(() => {
    const touch = () => {
      lastActivity.current = Date.now();
    };
    touch();
    for (const e of ACTIVITY_EVENTS) window.addEventListener(e, touch, { passive: true });
    const check = () => {
      if (locking.current || !idleExpired(lastActivity.current, Date.now(), idleMinutes)) return;
      locking.current = true;
      mutate(undefined, {
        onSettled: () => {
          locking.current = false;
        },
      });
    };
    const timer = window.setInterval(check, IDLE_CHECK_MS);
    // A laptop that slept: timers were paused, so check as soon as the page is seen again.
    document.addEventListener("visibilitychange", check);
    return () => {
      for (const e of ACTIVITY_EVENTS) window.removeEventListener(e, touch);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [idleMinutes, mutate]);

  useEffect(() => {
    const ms = msUntilExpiry(expiresAt, Date.now());
    if (ms === null) return;
    // A second past the time, so the server already answers "expired".
    const timer = window.setTimeout(onExpiry, timerDelay(ms + 1_000));
    return () => window.clearTimeout(timer);
  }, [expiresAt, onExpiry]);

  return null;
}
