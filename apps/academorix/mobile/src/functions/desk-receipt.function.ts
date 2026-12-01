import type { DeskPaymentMethod, Money } from "@academorix/domain";

/*
 * The desk receipt's pure rule (HIGH RISK, money). A receipt shows what the TILL recorded for THIS
 * payment, cash rounding included (the front desk's till movement amount, which commerce also
 * posts to the cash drawer). That figure is `deskTaken`, integer minor units. The order's
 * `paidAtDesk` is NOT used: it is the invoice's cumulative desk credit and leaves the rounding out.
 * When the server's answer does not carry `deskTaken`, there is no amount: the receipt says
 * "confirming" and never falls back to the amount the screen asked for or any other figure.
 * No React or native import.
 */

/** The server's answer to a recorded desk payment, as far as the receipt reads it. */
export interface RecordedDeskPayment {
  number: string;
  /** The till's recorded amount for this payment, rounding included; absent = confirming. */
  deskTaken?: Money | undefined;
  paidOn: string | null;
}

/** What the desk receipt shows. `amount` is null while the server's figure is missing. */
export interface DeskReceiptData {
  /** The order the payment was recorded against (`order.number`). */
  orderNumber: string;
  /** The invoice number the desk paid. */
  invoiceNumber: string;
  /** What the till recorded for this payment (rounding included), integer minor units; null = confirming. */
  amount: Money | null;
  method: DeskPaymentMethod;
  /** The receipt number or terminal reference the cashier typed. */
  reference: string;
  /** The day the server marked the order paid (an ISO date), when it says. */
  paidOn: string | null;
}

/** The recorded amount: the till's figure when it is a whole, positive count of minor units. */
export function recordedAmount(recorded: Pick<RecordedDeskPayment, "deskTaken">): Money | null {
  const m = recorded.deskTaken;
  if (!m) return null;
  return Number.isSafeInteger(m.amountMinor) && m.amountMinor > 0 ? m : null;
}

/** Build the receipt from the server's answer; the client contributes only what the cashier typed. */
export function buildDeskReceipt(
  recorded: RecordedDeskPayment,
  typed: { invoiceNumber: string; method: DeskPaymentMethod; reference: string },
): DeskReceiptData {
  return {
    orderNumber: recorded.number,
    invoiceNumber: typed.invoiceNumber,
    amount: recordedAmount(recorded),
    method: typed.method,
    reference: typed.reference,
    paidOn: recorded.paidOn,
  };
}
