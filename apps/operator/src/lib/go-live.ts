/*
 * "Mark live" on the academy page (pilot go-live). The server re-checks the reason and decides
 * the outcome; this only keeps an operator from sending a reason it will refuse and picks the
 * line that reports the server's answer.
 */

export const REASON_MIN = 10;
export const REASON_MAX = 500;

/** An operator reason is 10 to 500 characters after trimming. */
export function reasonOk(reason: string): boolean {
  const n = reason.trim().length;
  return n >= REASON_MIN && n <= REASON_MAX;
}

/** The server's answer: when the academy went live, and whether this call changed anything. */
export interface LiveResult {
  liveAt: string;
  changed: boolean;
}

/** Marked live just now, or live already (the call was a no-op). */
export function liveNoticeKey(
  result: LiveResult,
): "ops.detail.live.marked" | "ops.detail.live.already" {
  return result.changed ? "ops.detail.live.marked" : "ops.detail.live.already";
}
