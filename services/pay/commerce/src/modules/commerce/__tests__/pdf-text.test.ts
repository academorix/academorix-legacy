import { describe, expect, it } from "vitest";

import { pdfTextFrom } from "../functions/pdf-text.function";

const entries = [
  { key: "documents.pdf.footerText", value: { en: " Reg. 123 ", ar: "" } },
  { key: "documents.policies.refund", value: { ar: "سياسة" } },
];

describe("pdfTextFrom", () => {
  it("uses the document language, falling back to the other", () => {
    expect(pdfTextFrom(entries, "en")).toEqual({
      footer: "Reg. 123",
      refundPolicy: "سياسة",
      showTaxNumber: true,
    });
    expect(pdfTextFrom(entries, "ar").footer).toBe("Reg. 123");
  });
  it("is empty by default", () => {
    expect(pdfTextFrom([], "en")).toEqual({
      footer: null,
      refundPolicy: null,
      showTaxNumber: true,
    });
  });
  it("hides the tax number only when switched off", () => {
    expect(pdfTextFrom([{ key: "tax.showTaxNumber", value: false }], "en").showTaxNumber).toBe(
      false,
    );
  });
});
