import type { PrivateBookingView } from "@academorix/api";
import { describe, expect, it } from "vitest";

import { familyPrice } from "../family-price";

const aed = (amountMinor: number) => ({ amountMinor, currency: "AED" });
const invoice = (amountMinor: number, currency = "AED") => ({
  orderId: `ord_${amountMinor}`,
  invoiceId: null,
  invoiceNumber: null,
  status: "pending" as const,
  payerName: "Family",
  amount: { amountMinor, currency },
});
const booking = (
  kind: PrivateBookingView["kind"],
  price: PrivateBookingView["price"],
  invoices: ReturnType<typeof invoice>[] = [],
): Pick<PrivateBookingView, "kind" | "price" | "payment"> => ({
  kind,
  price,
  payment: invoices.length ? { status: "unpaid", invoices } : null,
});

describe("the family's own price for a proposed private session (M6)", () => {
  it("a one-to-one proposal's price is the family's own amount, in integer minor units", () => {
    expect(familyPrice(booking("one_to_one", aed(15000)))).toEqual({
      kind: "own",
      amount: aed(15000),
    });
  });

  it("a small group's whole-booking price is never shown as the family's price", () => {
    expect(familyPrice(booking("small_group", aed(22500)))).toEqual({ kind: "unknown" });
  });

  it("the invoices the family pays are its own amount, not the booking's quote", () => {
    expect(familyPrice(booking("small_group", aed(22500), [invoice(11250)]))).toEqual({
      kind: "own",
      amount: aed(11250),
    });
    expect(familyPrice(booking("one_to_one", aed(15000), [invoice(7000), invoice(8000)]))).toEqual({
      kind: "own",
      amount: aed(15000),
    });
  });

  it("invoices in two currencies are not summed", () => {
    expect(
      familyPrice(booking("small_group", aed(22500), [invoice(100), invoice(100, "USD")])),
    ).toEqual({
      kind: "unknown",
    });
  });

  it("no price at all is free", () => {
    expect(familyPrice(booking("one_to_one", null))).toEqual({ kind: "free" });
    expect(familyPrice(booking("small_group", null))).toEqual({ kind: "free" });
  });
});
