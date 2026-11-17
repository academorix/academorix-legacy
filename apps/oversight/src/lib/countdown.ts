/*
 * The arithmetic of "try again in 0:45" with no React (the node test runs this file as it is). A
 * server that refuses with `resource_exhausted` says how long to wait (`Retry-After`, kept on the
 * error as `retryAfterSeconds`). The screen turns that into a deadline once, when the refusal
 * arrives, and reads what is left from a clock: the number on screen can never drift from the
 * server's answer, and a screen that was hidden for a minute shows the right time when it returns.
 */

/** The longest wait a screen counts down in words and numbers; a longer one is "later". */
export const COUNTDOWN_LIMIT_SECONDS = 60 * 60;

/** The wait the server named, in whole seconds (a refusal that named none has none). */
export function retryAfterOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const e = error as { code?: unknown; retryAfterSeconds?: unknown };
  if (e.code !== "resource_exhausted" && e.code !== "unavailable") return undefined;
  const seconds = e.retryAfterSeconds;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : undefined;
}

/** The moment the wait ends (ms since the epoch), or `null` when there is nothing to wait for. */
export function deadlineOf(retryAfterSeconds: number | undefined, nowMs: number): number | null {
  return retryAfterSeconds === undefined || retryAfterSeconds <= 0
    ? null
    : nowMs + retryAfterSeconds * 1000;
}

/** Whole seconds left, rounded up so "0:00" only shows once the wait is over. */
export function secondsLeft(deadlineMs: number | null, nowMs: number): number {
  if (deadlineMs === null) return 0;
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

/** True while there is time left to wait. */
export const isWaiting = (deadlineMs: number | null, nowMs: number): boolean =>
  secondsLeft(deadlineMs, nowMs) > 0;

/**
 * The clock text, in Latin digits whatever the language: `0:45`, `12:05`, `1:02:03` (the grouping
 * is the same in every language, so this is not a message of the catalogue).
 */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${minutes}:${two(seconds)}`;
}

/**
 * What a screen says of a wait: `none` (no wait), `counting` (a clock), `long` (longer than an
 * hour: "later", no clock) or `over` (it just ended: the action is offered again).
 */
export type WaitState = "none" | "counting" | "long" | "over";

export function waitState(
  retryAfterSeconds: number | undefined,
  deadlineMs: number | null,
  nowMs: number,
): WaitState {
  if (retryAfterSeconds === undefined || deadlineMs === null) return "none";
  if (retryAfterSeconds > COUNTDOWN_LIMIT_SECONDS)
    return isWaiting(deadlineMs, nowMs) ? "long" : "over";
  return isWaiting(deadlineMs, nowMs) ? "counting" : "over";
}
