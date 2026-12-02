import { describe, expect, it } from "vitest";

import { InvoiceDocument, type InvoicePdfData } from "../functions/invoice-document.function";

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

describe("columns add up and a credit note is its own document (money audit D-L3, D-L1)", () => {
  const withVat: InvoicePdfData = {
    ...base,
    rateBps: 500,
    lines: [
      {
        description: "Term fee",
        quantity: 1,
        unitMinor: 10_000,
        discountMinor: 1_000,
        netMinor: 9_000,
        taxMinor: 450,
        totalMinor: 9_450,
      },
    ],
    subtotalMinor: 10_000,
    discountMinor: 1_000,
    taxMinor: 450,
    totalMinor: 9_450,
    amountDueMinor: 9_450,
  };
  const render = (d: InvoicePdfData) => text(InvoiceDocument({ data: d, lang: "en" }));

  it("each row shows unit, discount, net, VAT and total; the footer rows sum to the total", () => {
    const t = render(withVat);
    for (const v of ["100.00", "10.00", "90.00", "4.50", "94.50"]) expect(t).toContain(v);
    expect(t).toContain("Total before VAT");
  });

  it("prices that include VAT say so and show the VAT as 'of which'", () => {
    const t = render({ ...withVat, subtotalMinor: 9_450, discountMinor: 0 });
    expect(t).toContain("Prices include VAT");
    expect(t).toMatch(/of which VAT \(5%\)/);
  });

  it("a credit note: 'Tax Credit Note' with the original invoice, negative amounts, no amount due", () => {
    const cn = {
      ...withVat,
      number: "CN-00001",
      creditNote: { originalNumber: "INV-00007", originalDate: "2026-11-01", reason: "Child left" },
    };
    expect(title(cn, "en")).toBe("Tax Credit Note CN-00001");
    expect(title(cn, "ar")).toContain("إشعار دائن ضريبي");
    const t = render(cn);
    expect(t).toContain("INV-00007");
    expect(t).toContain("-AED 94.50");
    expect(t).not.toContain("Amount due");
    expect(title({ ...cn, rateBps: 0, taxMinor: 0 }, "en")).toBe("Credit Note CN-00001");
  });
});

describe("a tax number is printed only on a document that charges VAT (follow-up)", () => {
  const withTrn = {
    ...base,
    issuer: {
      legalName: "Later LLC",
      address: "Sharjah",
      vatNumber: "100123456700003",
      crNumber: null,
    },
  };
  it("a non-VAT invoice never shows the number, even when the entity has one", () => {
    expect(text(InvoiceDocument({ data: withTrn, lang: "en" }))).not.toContain("100123456700003");
  });
  it("a VAT invoice shows it as TRN", () => {
    const t = text(
      InvoiceDocument({
        data: { ...withTrn, rateBps: 500, taxMinor: 2_500, totalMinor: 52_500 },
        lang: "en",
      }),
    );
    expect(t).toContain("TRN 100123456700003");
  });
});
