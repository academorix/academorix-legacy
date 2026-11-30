import type { Invoice, Money } from "@academorix/domain";
import { isPayable } from "@/src/components/family/money";

/** The offer's `payLink` as the server sent it when the offer was accepted: a snapshot. */
export interface OfferPayLink {
  number: string;
  status: string;
  amountDue: Money;
}

export interface OfferInvoiceView {
  number: string;
  /** The live invoice's amount; null until it is read. Never the offer's snapshot. */
  amount: Money | null;
  paid: boolean;
  /** Show the pay button: not paid, and (once read) the invoice still has something to pay. */
  payable: boolean;
}

/**
 * What the offer screen and card print about the first invoice. The amount and the paid state come
 * from the live invoice (the same read the pay sheet uses); the offer's own `amountDue` is a
 * one-time snapshot from the moment it was accepted and is never printed. While the invoice loads
 * (or fails to read) there is no amount and the snapshot's status word only decides the paid state.
 */
export function offerInvoiceView(
  link: OfferPayLink,
  invoice: Pick<Invoice, "status" | "amountDue"> | undefined,
): OfferInvoiceView {
  if (!invoice) {
    const paid = link.status === "paid";
    return { number: link.number, amount: null, paid, payable: !paid };
  }
  const paid = invoice.status === "paid";
  return {
    number: link.number,
    amount: invoice.amountDue,
    paid,
    payable: isPayable(invoice),
  };
}

/** The catalogue key for the invoice line: with no live amount it says so by leaving it out. */
export function offerInvoiceKey(
  view: OfferInvoiceView,
):
  | "mobile.enrollment.offer.invoice"
  | "mobile.enrollment.offer.invoiceLoading"
  | "mobile.enrollment.offer.invoicePaidNoAmount" {
  if (view.paid) return "mobile.enrollment.offer.invoicePaidNoAmount";
  return view.amount ? "mobile.enrollment.offer.invoice" : "mobile.enrollment.offer.invoiceLoading";
}
