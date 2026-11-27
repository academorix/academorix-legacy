import type { Money } from "@academorix/domain";

/*
 * What the till keeps for a cash or terminal payment (MB-8, ACA-743; HIGH RISK, money). Commerce
 * answers a recorded desk payment with `deskTaken`: what the drawer or terminal took, cash rounding
 * included. The till keeps that figure only when it is a whole, positive count of minor units in the
 * order's currency. Otherwise it keeps the figure the desk asked for before the payment: for cash
 * the server's rounded `cashDue`, never the unrounded amount due; for a terminal the amount due.
 * With neither there is no figure, and the caller refuses rather than file a zero or a guess.
 * No database or service import.
 */

/** The order view the desk read before taking the payment, as far as this rule reads it. */
export interface OrderBeforePayment {
  cashDue?: Money | null;
  invoice?: { amountDue: Money } | null;
}

/** A usable till figure: whole, positive minor units in `currency`; anything else is null. */
export function usableMinor(m: Money | null | undefined, currency: string): number | null {
  if (!m || m.currency !== currency) return null;
  return Number.isSafeInteger(m.amountMinor) && m.amountMinor > 0 ? m.amountMinor : null;
}

/** The amount the till movement records, or null when no trustworthy figure is known. */
export function tillAmountTaken(input: {
  method: "cash" | "card_terminal";
  currency: string;
  deskTaken: Money | null | undefined;
  before: OrderBeforePayment;
}): number | null {
  const taken = usableMinor(input.deskTaken, input.currency);
  if (taken != null) return taken;
  return input.method === "cash"
    ? usableMinor(input.before.cashDue, input.currency)
    : usableMinor(input.before.invoice?.amountDue, input.currency);
}
