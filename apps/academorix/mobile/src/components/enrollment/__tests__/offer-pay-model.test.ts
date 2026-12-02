import { describe, expect, it } from "vitest";
import { offerInvoiceView } from "../offer-pay-model";

const link = {
  number: "INV-1",
  status: "issued",
  amountDue: { amountMinor: 50_000, currency: "AED" },
};

describe("offerInvoiceView", () => {
  it("shows the live invoice's amount, not the amount stored on the offer", () => {
    const v = offerInvoiceView(link, {
      status: "issued",
      amountDue: { amountMinor: 42_500, currency: "AED" },
    });
    expect(v.amount).toEqual({ amountMinor: 42_500, currency: "AED" });
    expect(v.payable).toBe(true);
    expect(v.paid).toBe(false);
  });

  it("has no amount while the invoice loads", () => {
    const v = offerInvoiceView(link, undefined);
    expect(v.amount).toBeNull();
    expect(v.payable).toBe(true);
  });

  it("takes the paid state from the invoice once read", () => {
    const v = offerInvoiceView(link, {
      status: "paid",
      amountDue: { amountMinor: 0, currency: "AED" },
    });
    expect(v.paid).toBe(true);
    expect(v.payable).toBe(false);
  });
});
