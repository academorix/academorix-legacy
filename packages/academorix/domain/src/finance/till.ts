/*
 * Front desk cash handling (X.71): a cashier session ("till") is opened with a float, takes
 * cash in / out and desk payments, and is closed by counting the drawer. Integer minor units.
 *
 * expected cash = float + cash in − cash out + cash payments taken (card terminal and card-on-file
 * payments never touch the drawer; both are the till's card line). A variance beyond the review threshold needs a reason and a second
 * person (four-eyes) before the session is closed.
 */

export type TillStatus = "open" | "pending_review" | "closed";
export type TillMovementKind = "cash_in" | "cash_out" | "payment";
/** `card_on_file`: the payer's saved card charged from the desk with their consent (ACA-2442). */
export type TillPaymentMethod = "cash" | "card_terminal" | "card_on_file";

/** How the desk can take a payment, in the order it offers them. */
export const TILL_PAYMENT_METHODS: readonly TillPaymentMethod[] = [
  "card_terminal",
  "cash",
  "card_on_file",
];

/** A card payment (terminal or card on file): the till's card line, never the drawer's cash. */
export const isTillCardPayment = (method: TillPaymentMethod | null): boolean =>
  method === "card_terminal" || method === "card_on_file";

/** Above this absolute variance (minor units) the close waits for a second person. */
export const TILL_REVIEW_THRESHOLD_MINOR = 1_000;

export interface TillMovementLike {
  kind: TillMovementKind;
  method: TillPaymentMethod | null;
  amountMinor: number;
}

export interface TillTotals {
  floatMinor: number;
  cashInMinor: number;
  cashOutMinor: number;
  cashTakenMinor: number;
  cardTakenMinor: number;
  payments: number;
  expectedCashMinor: number;
}

export function tillTotals(floatMinor: number, moves: readonly TillMovementLike[]): TillTotals {
  const sum = (f: (m: TillMovementLike) => boolean) =>
    moves.filter(f).reduce((n, m) => n + m.amountMinor, 0);
  const cashInMinor = sum((m) => m.kind === "cash_in");
  const cashOutMinor = sum((m) => m.kind === "cash_out");
  const cashTakenMinor = sum((m) => m.kind === "payment" && m.method === "cash");
  const cardTakenMinor = sum((m) => m.kind === "payment" && isTillCardPayment(m.method));
  return {
    floatMinor,
    cashInMinor,
    cashOutMinor,
    cashTakenMinor,
    cardTakenMinor,
    payments: moves.filter((m) => m.kind === "payment").length,
    expectedCashMinor: floatMinor + cashInMinor - cashOutMinor + cashTakenMinor,
  };
}

export interface TillCloseCheck {
  expectedCashMinor: number;
  varianceMinor: number;
  needsReview: boolean;
  /** Why the close can't go ahead as asked; null when it can. */
  blocker: string | null;
}

/** Counted vs expected; a variance over the threshold needs a reason (and then a reviewer). */
export function checkTillClose(input: {
  totals: TillTotals;
  countedMinor: number;
  reason: string | null;
  threshold?: number;
}): TillCloseCheck {
  const { totals, countedMinor } = input;
  const varianceMinor = countedMinor - totals.expectedCashMinor;
  const needsReview = Math.abs(varianceMinor) > (input.threshold ?? TILL_REVIEW_THRESHOLD_MINOR);
  const blocker =
    !Number.isSafeInteger(countedMinor) || countedMinor < 0
      ? "Count the drawer — a whole, non-negative amount"
      : varianceMinor !== 0 && !(input.reason ?? "").trim()
        ? "Say why the drawer doesn't match"
        : null;
  return { expectedCashMinor: totals.expectedCashMinor, varianceMinor, needsReview, blocker };
}

/**
 * Change to hand back for cash received at the desk: tendered − due, or null when the cash
 * received doesn't cover the amount due (or isn't a whole, non-negative amount).
 */
export function cashChangeMinor(dueMinor: number, tenderedMinor: number): number | null {
  if (!Number.isSafeInteger(tenderedMinor) || tenderedMinor < dueMinor) return null;
  return tenderedMinor - dueMinor;
}

/** A cash out can't take more than the drawer should hold. */
export function cashOutBlocker(totals: TillTotals, amountMinor: number): string | null {
  return amountMinor > totals.expectedCashMinor
    ? "That's more cash than the drawer should hold"
    : null;
}

/** Four-eyes: the cashier never approves their own variance. */
export function tillReviewBlocker(input: {
  status: TillStatus;
  cashierUserId: string;
  reviewerUserId: string;
}): string | null {
  if (input.status !== "pending_review") return "This till isn't waiting for a review";
  if (input.cashierUserId === input.reviewerUserId)
    return "Someone other than the cashier has to approve the variance";
  return null;
}

/** RCT-000042 — a tenant's n-th desk receipt under its `invoicing.numbering.receiptPrefix`. */
export const receiptNumber = (seq: number, prefix = "R") =>
  `${prefix}-${String(seq).padStart(6, "0")}`;
