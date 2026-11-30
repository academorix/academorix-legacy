/*
 * "Mark live" on the academy page (pilot go-live). The server re-checks the reason and decides
 * the outcome; this only keeps an operator from sending a reason it will refuse and picks the
 * line that reports the server's answer.
 */

import { DEFAULT_REASON_RULE, reasonOkFor, type ReasonRule } from "./reason-rule.function.ts";

/** The built-in rule (10 to 500); the platform's own comes from `useReasonRule()` (lib/reason-rule.ts). */
export const REASON_MIN = DEFAULT_REASON_RULE.min;
export const REASON_MAX = DEFAULT_REASON_RULE.max;

/** An operator reason fits the rule (the built-in one when none is given) after trimming. */
export function reasonOk(reason: string, rule: ReasonRule = DEFAULT_REASON_RULE): boolean {
  return reasonOkFor(rule, reason);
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
