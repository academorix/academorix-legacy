import { describe, expect, it } from "vitest";

import { computeTax, creditNoteSplit } from "../../../index";

/* Money audit D-B3: under gross price entry, subtotal - discount is the VAT-INCLUSIVE total, so a
 * credit note's invoiceNet is total - tax (what the service now passes), not subtotal - discount. */

describe("credit-note VAT with prices that include VAT", () => {
  const t = computeTax([{ quantity: 1, unitMinor: 10_500, discountMinor: 0 }], 500, {
    entry: "gross",
    rounding: "line",
  });
  const invoiceNet = t.total - t.tax;

  it("the invoice is 105.00 of which VAT 5.00; net is total - tax, not subtotal - discount", () => {
    expect(t).toMatchObject({ subtotal: 10_500, discount: 0, tax: 500, total: 10_500 });
    expect(invoiceNet).toBe(10_000);
    expect(t.subtotal - t.discount).not.toBe(invoiceNet); // the old input
  });

  it("a full credit of 105.00 reverses exactly 100.00 + 5.00", () => {
    expect(
      creditNoteSplit({
        refundGross: 10_500,
        invoiceNet,
        invoiceTax: t.tax,
        alreadyCreditedNet: 0,
        alreadyCreditedTax: 0,
      }),
    ).toEqual({ net: 10_000, tax: 500 });
  });

  it("a partial credit is proportional and the rest closes exactly (no phantom 5.00 left)", () => {
    const first = creditNoteSplit({
      refundGross: 5_250,
      invoiceNet,
      invoiceTax: t.tax,
      alreadyCreditedNet: 0,
      alreadyCreditedTax: 0,
    });
    expect(first).toEqual({ net: 5_000, tax: 250 });
    const rest = creditNoteSplit({
      refundGross: 5_250,
      invoiceNet,
      invoiceTax: t.tax,
      alreadyCreditedNet: first.net,
      alreadyCreditedTax: first.tax,
    });
    expect(rest).toEqual({ net: 5_000, tax: 250 });
    // The old input (net 105.00) would have called a full refund partial and left VAT behind.
    expect(
      creditNoteSplit({
        refundGross: 10_500,
        invoiceNet: t.subtotal - t.discount,
        invoiceTax: t.tax,
        alreadyCreditedNet: 0,
        alreadyCreditedTax: 0,
      }).tax,
    ).not.toBe(500);
  });
});
