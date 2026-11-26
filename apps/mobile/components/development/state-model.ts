import { isNotAvailable } from "@academorix/api";

/**
 * Display states for the development, tests, competition, match and video screens (pure, so the
 * choice is unit-tested). Nothing here decides who may do what or changes a score: it only says
 * whether a read is known, waiting or failed, so a missing answer never looks like "none".
 */

/** The minimum of a React Query result these helpers read. */
export interface ReadShape {
  data: unknown;
  isError: boolean;
  error: unknown;
  fetchStatus: string;
}

/**
 * A secondary read with no data that did not finish: it failed, or it is paused offline. A module
 * that is switched off (`isNotAvailable`) is a fact about the build, not a fault: no failure.
 */
export function readFailure(q: ReadShape, online: boolean): boolean {
  if (q.data !== undefined) return false;
  if (isNotAvailable(q.error)) return false;
  return q.isError || !online || q.fetchStatus === "paused";
}

/**
 * Match mode and its event log. `ready`: the server's log is here. `gate`: it is not, the phone is
 * online and nothing is queued, so the pad would read "Not started 0-0": wait for it. `partial`: it
 * is not here but taps are queued, so they stay visible with a line that the score may be
 * incomplete. `offline`: it is not here, nothing is queued and the phone is offline: the pad opens
 * with an empty log (offline-first: a coach starts recording pitch-side with no signal; the taps
 * queue and sync later), with the same line that the score may be incomplete.
 */
export type LogGate = "ready" | "gate" | "partial" | "offline";

export function logGate(hasLog: boolean, queued: number, online = true): LogGate {
  if (hasLog) return "ready";
  if (queued > 0) return "partial";
  return online ? "gate" : "offline";
}

/**
 * The live score keeps its last answer when a refresh fails or is paused offline. Returns the
 * time of that answer when the screen must say so ("Updated 14:05, trying again"), else null.
 */
export function staleSince(q: {
  data: unknown;
  isRefetchError: boolean;
  fetchStatus: string;
  dataUpdatedAt: number;
  online: boolean;
}): number | null {
  if (q.data === undefined || q.dataUpdatedAt <= 0) return null;
  return q.isRefetchError || !q.online || q.fetchStatus === "paused" ? q.dataUpdatedAt : null;
}

/**
 * Whether the coach may add test results to the chosen session. A new session is the coach's own
 * call. For an existing one the server's flag decides; while it is still being asked (online and
 * fetching) the form waits, so it never opens editable on a guess. Offline or after a failure the
 * entry stays open: it is saved on the phone and the server decides when it syncs.
 */
export type RecordAccess = "yes" | "no" | "checking";

export function recordAccess(input: {
  sessionId: string | null;
  canRecord: boolean | undefined;
  fetching: boolean;
}): RecordAccess {
  if (!input.sessionId) return "yes";
  if (input.canRecord !== undefined) return input.canRecord ? "yes" : "no";
  return input.fetching ? "checking" : "yes";
}

/**
 * A highlight reel's review (the one-time approval token). `ready`: the token is here. `checking`:
 * still being read. `failed`: the read failed, so Share stays off and the screen says why. `none`:
 * the server answered without a token (the server's own refusal).
 */
export type ReviewShare = "ready" | "checking" | "failed" | "none";

export function reviewShare(input: {
  token: string | null;
  hasData: boolean;
  isError: boolean;
}): ReviewShare {
  if (input.token) return "ready";
  if (input.hasData) return "none";
  return input.isError ? "failed" : "checking";
}
