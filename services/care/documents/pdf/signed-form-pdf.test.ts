import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { paragraphs, signedAtLabel } from "./signed-form-document";
import { renderSignedFormPdf, type SignedFormPdfData } from "./signed-form-pdf";

const data: SignedFormPdfData = {
  academyName: "Al Noor Sports Academy",
  requestId: "sgr_01JTESTREQUEST0000000000",
  title: "Participation waiver",
  templateVersion: 2,
  athleteName: "Adam Al Mansoori",
  text: "I agree that Adam may take part in training and matches at the academy.\n\nI understand the risks of the sport and will tell the coach about any injury.",
  signerName: "Layla Al Mansoori",
  typedName: "Layla Al Mansoori",
  drawnSvgPath: "M10 60 L40 20 L70 70 L100 30 L130 65 L170 25 L220 60",
  signedAt: "2026-10-15T09:30:00.000Z",
  validUntil: "2027-10-15",
  documentHash: "a".repeat(64),
  hashMatches: true,
};

const pageCount = (bytes: Uint8Array) =>
  (
    Buffer.from(bytes)
      .toString("latin1")
      .match(/\/Type\s*\/Page\b/g) ?? []
  ).length;

describe("renderSignedFormPdf", () => {
  it("renders a PDF in English and Arabic", async () => {
    for (const lang of ["en", "ar"] as const) {
      const bytes = await renderSignedFormPdf(
        lang === "ar"
          ? {
              ...data,
              title: "إقرار المشاركة",
              athleteName: "آدم المنصوري",
              text: "أقرّ بأن آدم يشارك في التدريب والمباريات في الأكاديمية.\n\nأتحمّل مخاطر الرياضة وسأبلغ المدرب بأي إصابة.",
              signerName: "ليلى المنصوري",
              typedName: "ليلى المنصوري",
            }
          : data,
        lang,
      );
      expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(bytes.byteLength).toBeGreaterThan(5000);
      // PREVIEW_DIR=/some/dir to look at the pages (the visual check for RTL / shaping).
      if (process.env.PREVIEW_DIR)
        writeFileSync(`${process.env.PREVIEW_DIR}/signed-form-${lang}.pdf`, bytes);
    }
  }, 30_000);

  it("renders the mismatch warning variant and an open-ended validity", async () => {
    const bytes = await renderSignedFormPdf(
      { ...data, hashMatches: false, validUntil: null },
      "en",
    );
    expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  }, 30_000);

  it("wraps a long form onto a second page", async () => {
    const text = Array.from(
      { length: 60 },
      (_, i) => `Clause ${i + 1}. The member agrees to follow the academy rules at all sessions.`,
    ).join("\n\n");
    const bytes = await renderSignedFormPdf({ ...data, text }, "en");
    expect(pageCount(bytes)).toBeGreaterThanOrEqual(2);
  }, 30_000);
});

describe("form text helpers", () => {
  it("splits paragraphs on blank lines and drops empty ones", () => {
    expect(paragraphs("One.\r\n\r\nTwo\nstill two.\n\n\n\n  \nThree.")).toEqual([
      "One.",
      "Two\nstill two.",
      "Three.",
    ]);
    expect(paragraphs("   ")).toEqual([]);
  });

  it("prints the signing instant in UTC with Latin digits in both languages", () => {
    expect(signedAtLabel("2026-10-15T09:30:00.000Z", "en")).toBe("15 Oct 2026, 09:30 UTC");
    expect(signedAtLabel("2026-10-15T23:05:00.000Z", "ar")).toMatch(/2026.*23:05 UTC$/);
  });
});
