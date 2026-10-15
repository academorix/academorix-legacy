import { writeFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { renderInvoicePdf, type InvoicePdfData } from "./invoice-pdf";

const data: InvoicePdfData = {
  number: "INV-0002",
  status: "issued",
  issuedOn: "2026-10-01",
  dueOn: "2026-10-15",
  currency: "SAR",
  lines: [
    {
      description: "Swimming · Level 2 · Tuesdays",
      quantity: 1,
      unitMinor: 100000,
      totalMinor: 115000,
    },
    { description: "كرة القدم · تحت 12", quantity: 2, unitMinor: 20000, totalMinor: 46000 },
  ],
  subtotalMinor: 140000,
  discountMinor: 0,
  taxMinor: 21000,
  totalMinor: 161000,
  amountDueMinor: 161000,
  rateBps: 1500,
  notes: "Pay in the family app under Payments.",
  payerName: "Layla Al Mansoori",
  athleteName: "Adam Al Mansoori",
  issuer: {
    legalName: "Al Noor Sports Academy LLC",
    address: "Riyadh, Saudi Arabia",
    vatNumber: "300012345600003",
    crNumber: "1010123456",
  },
};

describe("renderInvoicePdf", () => {
  it("renders a PDF in English and Arabic", async () => {
    for (const lang of ["en", "ar"] as const) {
      const bytes = await renderInvoicePdf(data, lang);
      expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(bytes.byteLength).toBeGreaterThan(5000);
      // PREVIEW_DIR=/some/dir to look at the pages (the visual check for RTL / shaping).
      if (process.env.PREVIEW_DIR)
        writeFileSync(`${process.env.PREVIEW_DIR}/invoice-${lang}.pdf`, bytes);
    }
  }, 30_000);

  it("wraps a 40-line invoice onto a second page", async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({
      description: `Session pack ${i + 1} · Swimming · Level 2`,
      quantity: 1,
      unitMinor: 10000,
      totalMinor: 10000,
    }));
    const bytes = await renderInvoicePdf({ ...data, lines }, "en");
    const pages =
      Buffer.from(bytes)
        .toString("latin1")
        .match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
