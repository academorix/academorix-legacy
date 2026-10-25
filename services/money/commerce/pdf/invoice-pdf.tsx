import { registerFonts, renderPdf } from "@academorix/pdf";

import {
  InvoiceDocument,
  invoiceFonts,
  type InvoiceLang,
  type InvoicePdfData,
} from "./invoice-document";

export type { InvoiceLang, InvoicePdfData };

/** The invoice as PDF bytes in English, Arabic (RTL) or Russian. Fonts are registered once per process. */
export async function renderInvoicePdf(
  data: InvoicePdfData,
  lang: InvoiceLang,
): Promise<Uint8Array> {
  registerFonts(invoiceFonts());
  return renderPdf(<InvoiceDocument data={data} lang={lang} />);
}
