import { describe, expect, it } from "vitest";

import { computeTax, heldTotalWithVat, type TaxPolicy } from "../tax";

/*
 * N6-5: the queue's price for a held pay-as-you-go session equals the total the invoice carries, because both are the same
 * `computeTax` call on the one line. The cases the readers named: price entered net, price entered VAT-inclusive, and a
 * 3-decimal currency's provider step.
 */
const net: TaxPolicy = { entry: "net", rounding: "line" };
const gross: TaxPolicy = { entry: "gross", rounding: "line" };
const doc: TaxPolicy = { entry: "net", rounding: "document" };
const invoiceTotal = (unit: number, bps: number, policy: TaxPolicy, currency: string) =>
  computeTax([{ quantity: 1, unitMinor: unit, discountMinor: 0 }], bps, policy, currency).total;

describe("heldTotalWithVat", () => {
  it("a price entered net gets the VAT on top", () => {
    expect(heldTotalWithVat(1000, 500, net, "AED")).toBe(1050);
  });

  it("a price entered VAT-inclusive is already the total: nothing is added on top", () => {
    expect(heldTotalWithVat(1000, 500, gross, "AED")).toBe(1000);
  });

  it("a 3-decimal currency follows the provider step, like the invoice", () => {
    // 12.340 BHD at 10%: the invoice rounds the tax to the step, not the plain 1234.
    const total = heldTotalWithVat(12340, 1000, net, "BHD");
    expect(total).toBe(invoiceTotal(12340, 1000, net, "BHD"));
    expect(total % 10).toBe(0);
    expect(total).not.toBe(12340 + 1234);
  });

  it("equals the invoice's total in every combination", () => {
    for (const policy of [net, gross, doc])
      for (const [unit, bps, cur] of [
        [1000, 500, "AED"],
        [12340, 1000, "BHD"],
        [9999, 1500, "SAR"],
        [0, 500, "AED"],
      ] as const)
        expect(heldTotalWithVat(unit, bps, policy, cur)).toBe(invoiceTotal(unit, bps, policy, cur));
  });
});
