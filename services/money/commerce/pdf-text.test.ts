import { describe, expect, it } from "vitest";

import { pdfTextFrom } from "./pdf-text";

const entries = [
  { key: "documents.pdf.footerText", value: { en: " Reg. 123 ", ar: "" } },
  { key: "documents.policies.refund", value: { ar: "سياسة" } },
];

describe("pdfTextFrom", () => {
  it("uses the document language, falling back to the other", () => {
    expect(pdfTextFrom(entries, "en")).toEqual({ footer: "Reg. 123", refundPolicy: "سياسة" });
    expect(pdfTextFrom(entries, "ar").footer).toBe("Reg. 123");
  });
  it("is empty by default", () => {
    expect(pdfTextFrom([], "en")).toEqual({ footer: null, refundPolicy: null });
  });
});
