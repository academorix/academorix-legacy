/*
 * The Ops idle lock, as pure rules. The server enforces the operator session policy whatever the
 * page does (identity/operator-session.ts); the page only keeps time so it can lock itself — and
 * tell the server — when the person stops using it, instead of waiting for the next refusal.
 * A tab that polls in the background would otherwise look "active" to the server forever.
 */

/** The events that count as the person using the page. */
export const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

/** How often the page compares the clock with the last activity. */
export const IDLE_CHECK_MS = 15_000;

/** The timeout the page uses when the server did not say (it always does). */
export const DEFAULT_IDLE_MINUTES = 30;

/** Whether the page has sat idle past the timeout. An unusable timeout reads as the default. */
export function idleExpired(lastActivityAt: number, now: number, idleMinutes: number): boolean {
  const minutes =
    Number.isFinite(idleMinutes) && idleMinutes > 0 ? idleMinutes : DEFAULT_IDLE_MINUTES;
  return now - lastActivityAt >= minutes * 60_000;
}

/**
 * Milliseconds until the operator session passes its maximum age (never negative; null when the
 * server gave no usable time). The page re-reads the session then, and signs out when the server
 * says it has expired.
 */
export function msUntilExpiry(expiresAt: string | null | undefined, now: number): number | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** `setTimeout` takes at most 2^31 − 1 ms; a longer wait is cut to a day and re-armed. */
export const timerDelay = (ms: number): number => Math.min(ms, 86_400_000);
