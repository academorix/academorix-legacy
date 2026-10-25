/** Academy-written PDF text (settings audit slice 6): footer and refund policy, `{ en, ar, ru? }` each. Pure. */

export interface PdfText {
  footer: string | null;
  refundPolicy: string | null;
  /** `tax.showTaxNumber`: print the entity's tax registration number (default yes). */
  showTaxNumber: boolean;
}

/** The text in the document's language, else English, else Arabic; empty becomes null. */
function pick(v: unknown, lang: "en" | "ar" | "ru"): string | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s = [o[lang], o.en, o.ar].find((x) => typeof x === "string" && x.trim());
  return typeof s === "string" ? s.trim() : null;
}

export function pdfTextFrom(
  entries: { key: string; value: unknown }[],
  lang: "en" | "ar" | "ru",
): PdfText {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  return {
    footer: pick(v("documents.pdf.footerText"), lang),
    refundPolicy: pick(v("documents.policies.refund"), lang),
    showTaxNumber: v("tax.showTaxNumber") !== false,
  };
}
