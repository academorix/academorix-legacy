import { describe, expect, it } from "vitest";

import { ocrDocumentFill, ocrKindForDocument, type OcrJob } from "../core/ocr";

const job = (fields: Record<string, string | null>): Pick<OcrJob, "fields"> => ({
  fields: Object.entries(fields).map(([key, value]) => ({
    key,
    type: "text",
    required: false,
    value,
    confidence: 0.95,
    band: "high",
    source: "engine",
    issue: null,
  })),
});

describe("ocrKindForDocument", () => {
  it("maps athlete and staff document types onto scan kinds", () => {
    expect(ocrKindForDocument("passport")).toBe("passport");
    expect(ocrKindForDocument("emirates_id")).toBe("national_id");
    expect(ocrKindForDocument("work_permit")).toBe("visa");
    expect(ocrKindForDocument("birth_certificate")).toBe("certificate");
    expect(ocrKindForDocument("cv")).toBeNull();
    expect(ocrKindForDocument(null)).toBeNull();
  });
});

describe("ocrDocumentFill", () => {
  const today = "2026-10-24";

  it("fills an identity document's number and expiry", () => {
    expect(
      ocrDocumentFill(job({ document_number: "n 1234-567", expiry_date: "2030-01-31" }), today),
    ).toEqual({ number: "N1234567", expiresOn: "2030-01-31" });
  });

  it("fills a certificate's reference, dates and title", () => {
    expect(
      ocrDocumentFill(
        job({
          reference: "FA-9921",
          issued_on: "2025-03-01",
          expires_on: "2028-03-01",
          title: "Emergency first aid",
        }),
        today,
      ),
    ).toEqual({
      number: "FA9921",
      issuedOn: "2025-03-01",
      expiresOn: "2028-03-01",
      title: "Emergency first aid",
    });
  });

  it("drops what is malformed: a future issue date, an expiry before issue, a short number", () => {
    expect(
      ocrDocumentFill(
        job({ reference: "12", issued_on: "2027-01-01", expires_on: "31/01/2030", title: "x" }),
        today,
      ),
    ).toEqual({});
    expect(
      ocrDocumentFill(job({ issued_on: "2025-03-01", expires_on: "2024-03-01" }), today),
    ).toEqual({ issuedOn: "2025-03-01" });
  });
});
