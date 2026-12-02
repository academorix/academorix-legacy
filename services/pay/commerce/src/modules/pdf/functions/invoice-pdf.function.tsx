import { registerFonts, renderPdf } from "@academorix/pdf";

import {
  InvoiceDocument,
  invoiceFonts,
  type InvoiceLang,
  type InvoicePdfData,
} from "./invoice-document.function";

export type { InvoiceLang, InvoicePdfData };

/** The invoice as PDF bytes in English or Arabic (RTL). Fonts are registered once per process. */
export async function renderInvoicePdf(
  data: InvoicePdfData,
  lang: InvoiceLang,
): Promise<Uint8Array> {
  registerFonts(invoiceFonts());
  return renderPdf(<InvoiceDocument data={data} lang={lang} />);
}
