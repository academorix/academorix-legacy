import { OPS_IDLE_LOCK_MINUTES, useIdleLock } from "@academorix/web-ui/lock";
import { useEffect } from "react";

import { sessionLock } from "@/functions/backend.function";
import { msUntilExpiry, timerDelay } from "@/functions/idle.function";

/*
 * The Ops idle lock (the page's half). After 10 minutes without a key press, pointer press, wheel or
 * touch in any Ops tab (or the operator policy's own idle limit, when shorter) the page locks
 * itself: the shared lock store (`@academorix/web-ui/lock`) tells the server
 * (`POST /identity/me/operator-session/lock`) and every other tab, and the shell shows the lock
 * screen. It also re-reads the session when the operator maximum age passes, so the shell signs
 * out then.
 *
 * Presentation only: the server applies its limits to every operator request whatever this does
 * (identity/operator-session.ts, identity/session-lock.ts). Renders nothing.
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
  useIdleLock(sessionLock, Math.min(OPS_IDLE_LOCK_MINUTES, idleMinutes));

  useEffect(() => {
    const ms = msUntilExpiry(expiresAt, Date.now());
    if (ms === null) return;
    // A second past the time, so the server already answers "expired".
    const timer = window.setTimeout(onExpiry, timerDelay(ms + 1_000));
    return () => window.clearTimeout(timer);
  }, [expiresAt, onExpiry]);

  return null;
}
