import { describe, expect, it } from "vitest";

import {
  buildZatcaInvoice,
  computeTax,
  displayPriceMinor,
  familyPrice,
  roundCash,
  shownPrice,
  vatIncludedFor,
} from "../tax";

const three = [1, 2, 3].map(() => ({ quantity: 1, unitMinor: 333, discountMinor: 0 }));

describe("tax policy", () => {
  it("defaults to net entry, line rounding", () => {
    expect(computeTax(three, 500).tax).toBe(51);
  });

  it("document rounding rounds VAT once; the last line absorbs it", () => {
    const t = computeTax(three, 500, { entry: "net", rounding: "document" });
    expect(t.tax).toBe(50); // 999 * 5% = 49.95 -> 50
    expect(t.lines.reduce((s, l) => s + l.taxMinor, 0)).toBe(50);
    expect(t.total).toBe(999 + 50);
    expect(t.lines.every((l) => l.totalMinor === l.netMinor + l.taxMinor)).toBe(true);
  });

  it("gross entry splits the entered price; subtotal - discount = total", () => {
    const t = computeTax([{ quantity: 2, unitMinor: 5_250, discountMinor: 500 }], 500, {
      entry: "gross",
      rounding: "line",
    });
    expect(t.total).toBe(10_000);
    expect(t.net + t.tax).toBe(10_000);
    expect(t.subtotal - t.discount).toBe(t.total);
    expect(t.tax).toBe(476); // 10_000 - round(10_000 / 1.05)
  });

  it("gross + document keeps the entered total exactly", () => {
    const t = computeTax(three, 500, { entry: "gross", rounding: "document" });
    expect(t.total).toBe(999);
    expect(t.net + t.tax).toBe(999);
    expect(t.lines.reduce((s, l) => s + l.netMinor + l.taxMinor, 0)).toBe(999);
  });

  it("shows prices inclusive or exclusive for either entry", () => {
    expect(displayPriceMinor(10_000, 500, "net", "inclusive")).toBe(10_500);
    expect(displayPriceMinor(10_000, 500, "net", "exclusive")).toBe(10_000);
    expect(displayPriceMinor(10_500, 500, "gross", "exclusive")).toBe(10_000);
    expect(displayPriceMinor(10_500, 500, "gross", "inclusive")).toBe(10_500);
  });

  it("shownPrice: a family's price with its VAT marker; no VAT or no policy leaves it as stored", () => {
    const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });
    const p = { display: "inclusive", entry: "net", rateBps: 500 } as const;
    expect(shownPrice(aed(10_000), p)).toEqual({ price: aed(10_500), vat: "incl" });
    expect(shownPrice(aed(10_000), { ...p, display: "exclusive" })).toEqual({
      price: aed(10_000),
      vat: "excl",
    });
    expect(shownPrice(aed(10_000), { ...p, rateBps: 0 })).toEqual({
      price: aed(10_000),
      vat: null,
    });
    expect(shownPrice(aed(10_000), null)).toEqual({ price: aed(10_000), vat: null });
  });

  it("rounds cash half-up to the step, and not at all when the step is 0 or 1", () => {
    expect(roundCash(1_012, 25)).toEqual({ tenderedMinor: 1_000, adjustmentMinor: -12 });
    expect(roundCash(1_013, 25)).toEqual({ tenderedMinor: 1_025, adjustmentMinor: 12 });
    expect(roundCash(1_013, 0).adjustmentMinor).toBe(0);
    expect(roundCash(1_013, 1).tenderedMinor).toBe(1_013);
  });

  it("ZATCA uses the stored net and VAT so document rounding carries through", () => {
    const d = buildZatcaInvoice({
      uuid: "u",
      number: "INV-1",
      kind: "simplified",
      typeCode: 388,
      issuedAt: "2026-10-21T10:00:00.000Z",
      icv: 1,
      currency: "SAR",
      seller: { name: "A", vatNumber: "300000000000003", crNumber: null, address: null },
      buyer: null,
      rateBps: 1500,
      lines: [
        {
          name: "x",
          quantity: 1,
          unitMinor: 1_150,
          discountMinor: 0,
          netMinor: 1_000,
          taxMinor: 150,
        },
      ],
    });
    expect(d.totals).toEqual({ net: "10.00", vat: "1.50", total: "11.50" });
    expect(d.lines[0]!.unitPrice).toBe("10.00");
  });
});

describe("billing day 1: family prices with VAT included (item 9)", () => {
  it("an entity's own choice wins; otherwise UAE and Saudi include VAT", () => {
    expect(vatIncludedFor({ ent_abc123: false }, "ent_abc123", "AE")).toBe(false);
    expect(vatIncludedFor({}, "ent_abc123", "AE")).toBe(true);
    expect(vatIncludedFor(null, null, "SA")).toBe(true);
    expect(vatIncludedFor({}, "ent_x", "OM")).toBe(false);
  });

  it("shows the VAT-included price and the VAT part from a net entry, and from a gross one", () => {
    expect(
      familyPrice({
        amountMinor: 10_000,
        currency: "AED",
        rateBps: 500,
        entry: "net",
        vatIncluded: true,
      }),
    ).toEqual({
      vatIncluded: true,
      rateBps: 500,
      amountMinor: 10_500,
      netMinor: 10_000,
      vatMinor: 500,
      totalMinor: 10_500,
      currency: "AED",
    });
    const gross = familyPrice({
      amountMinor: 10_500,
      currency: "AED",
      rateBps: 500,
      entry: "gross",
      vatIncluded: false,
    });
    expect(gross).toMatchObject({ amountMinor: 10_000, vatMinor: 500, totalMinor: 10_500 });
  });
});
