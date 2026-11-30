import { useI18n } from "@/components/i18n/i18n";

import { FrameworkCards } from "./framework/framework-page";

/*
 * Branding, the PDF look (row 12.33): the footer line printed on invoices and receipts, the one
 * setting the server holds for the academy's PDFs (`documents.pdf.footerText`, group `pdf` of the
 * documents page). The logo, colours and font of a PDF come from the brand kit above. A client
 * portal has no setting on the server, so none is drawn here.
 */
export function BrandingDocumentsCard() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="branding-pdf-title" className="space-y-3">
      <h2 className="sr-only" id="branding-pdf-title">
        {t("console.settings.branding.pdfTitle")}
      </h2>
      <FrameworkCards groups={["pdf"]} page="documents" scope="tenant" />
    </section>
  );
}
