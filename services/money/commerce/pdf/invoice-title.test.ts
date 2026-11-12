import { describe, expect, it } from "vitest";

import { InvoiceDocument, type InvoicePdfData } from "./invoice-document";

/* Money audit D-L2: "Tax Invoice" only when VAT is charged; no VAT row for an unregistered supplier. */

const base: InvoicePdfData = {
  number: "INV-00007",
  status: "issued",
  issuedOn: "2026-11-01",
  dueOn: "2026-11-15",
  currency: "AED",
  lines: [{ description: "Term fee", quantity: 1, unitMinor: 50_000, totalMinor: 50_000 }],
  subtotalMinor: 50_000,
  discountMinor: 0,
  taxMinor: 0,
  totalMinor: 50_000,
  amountDueMinor: 50_000,
  rateBps: 0,
  notes: null,
  payerName: "Khalid Parent",
  athleteName: null,
  issuer: { legalName: "Plain Academy LLC", address: "Sharjah", vatNumber: null, crNumber: null },
  zatcaQr: null,
};

const title = (d: InvoicePdfData, lang: "en" | "ar") =>
  (InvoiceDocument({ data: d, lang }) as unknown as { props: { title: string } }).props.title;

const text = (node: unknown): string =>
  typeof node === "string" || typeof node === "number"
    ? String(node)
    : Array.isArray(node)
      ? node.map(text).join(" ")
      : node && typeof node === "object" && "props" in node
        ? text((node as { props: { children?: unknown } }).props.children)
        : "";

describe("the document title follows whether VAT is charged", () => {
  it("not registered (rate 0): 'Invoice', no VAT row anywhere", () => {
    expect(title(base, "en")).toBe("Invoice INV-00007");
    expect(title(base, "ar")).toContain("فاتورة INV-00007");
    expect(title(base, "ar")).not.toContain("ضريبية");
    expect(text(InvoiceDocument({ data: base, lang: "en" }))).not.toMatch(/VAT \(/);
  });

  it("VAT charged: 'Tax Invoice' / 'فاتورة ضريبية' and the VAT row", () => {
    const withVat = { ...base, rateBps: 500, taxMinor: 2_500, totalMinor: 52_500 };
    expect(title(withVat, "en")).toBe("Tax Invoice INV-00007");
    expect(title(withVat, "ar")).toContain("فاتورة ضريبية");
    expect(text(InvoiceDocument({ data: withVat, lang: "en" }))).toMatch(/VAT \(5%\)/);
  });
});
