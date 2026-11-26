import type { Money } from "@academorix/domain";
import type { TillDay, TillState } from "@academorix/api";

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

export type TillAction = "open" | "cash_in" | "cash_out" | "close";

/** On close, counted minus expected (positive is over, negative is short); 0 for any other action. */
export function closeVariance(
  action: TillAction,
  countedMinor: number | null,
  expectedMinor: number,
): number {
  return action === "close" && countedMinor !== null ? countedMinor - expectedMinor : 0;
}

/** What the till form refuses before anything is sent: an amount, a note, or a variance reason. */
export type TillFormError = "amount" | "note" | "reason";

export function tillFormErrors(
  action: TillAction,
  amountMinor: number | null,
  note: string,
  varianceMinor: number,
): { amount?: "amount"; note?: "note" | "reason" } {
  const e: { amount?: "amount"; note?: "note" | "reason" } = {};
  const moves = action === "cash_in" || action === "cash_out";
  if (amountMinor === null || amountMinor < 0 || (moves && amountMinor === 0)) e.amount = "amount";
  if (moves && note.trim().length < 3) e.note = "note";
  if (action === "close" && varianceMinor !== 0 && note.trim().length < 3) e.note = "reason";
  return e;
}

/** Closing moves money on the books: the count and the difference are confirmed before sending. */
export function closeNeedsConfirm(action: TillAction, confirmed: boolean): boolean {
  return action === "close" && !confirmed;
}

export type ZLineKey =
  | "float"
  | "cashIn"
  | "cashOut"
  | "cashTaken"
  | "cardTaken"
  | "expectedCash"
  | "counted"
  | "variance";

/** Z-report totals in print order; cash out is shown as money leaving the drawer (negative). */
export function zReportLines(
  day: Pick<TillDay, "totals" | "counted" | "variance">,
): readonly { key: ZLineKey; money: Money }[] {
  const t = day.totals;
  return [
    { key: "float", money: t.float },
    { key: "cashIn", money: t.cashIn },
    { key: "cashOut", money: { ...t.cashOut, amountMinor: -Math.abs(t.cashOut.amountMinor) } },
    { key: "cashTaken", money: t.cashTaken },
    { key: "cardTaken", money: t.cardTaken },
    { key: "expectedCash", money: t.expectedCash },
    { key: "counted", money: day.counted },
    { key: "variance", money: day.variance },
  ];
}
