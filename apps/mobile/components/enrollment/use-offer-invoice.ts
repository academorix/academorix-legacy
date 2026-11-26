import { useInvoice } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { type OfferInvoiceView, type OfferPayLink, offerInvoiceView } from "./offer-pay-model";

/** The first invoice behind an accepted offer, read live by its id (never the offer's snapshot). */
export function useOfferInvoice(
  link: (OfferPayLink & { invoiceId: Id<"invoice"> }) | null,
): OfferInvoiceView | null {
  const q = useInvoice((link?.invoiceId ?? "") as Id<"invoice">, link !== null);
  return link ? offerInvoiceView(link, q.data) : null;
}
