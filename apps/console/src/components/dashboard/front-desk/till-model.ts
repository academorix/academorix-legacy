import type { TillState } from "@academorix/api";

/*
 * Front desk till (X.71) — what the reception till panel shows. Pure, so the phase rules
 * are tested without React; the server re-checks every write.
 */

export type TillPhase = "hidden" | "closed" | "open" | "pending_review";

/** hidden: the role can neither run nor review a till. pending_review: closed, short or over. */
export function tillPhase(state: Pick<TillState, "session" | "can">): TillPhase {
  if (!state.can.run && !state.can.review) return "hidden";
  const s = state.session;
  if (!s || s.status === "closed") return "closed";
  return s.status;
}

/** True when the counted cash misses expected by more than the review threshold (either way). */
export function needsReview(varianceMinor: number, thresholdMinor: number): boolean {
  return Math.abs(varianceMinor) > thresholdMinor;
}
