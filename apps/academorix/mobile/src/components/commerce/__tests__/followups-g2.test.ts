import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { cardToday } from "../card-expiry-model";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("money follow-ups (11, 12, 56, 53, 135, 134, 133, 131, 54, 59, 63, 58)", () => {
  it("the desk pay link's answer leaves the mutation cache once unobserved", () => {
    const s = read("../../../../../../../packages/academorix/api/src/core/react/commerce.tsx");
    expect(s).toMatch(
      /useCreateInvoicePaymentLink = \(\) =>\s+useCommerceWrite\("createInvoicePaymentLink", \{ gcTime: 0 \}\)/,
    );
  });

  it("a desk payment is always tried, never paused and fired later", () => {
    const s = read("../../../../../../../packages/academorix/api/src/core/react/commerce.tsx");
    expect(s).toMatch(
      /useRecordDeskPayment = \(\) =>\s+useCommerceWrite\("recordDeskPayment", \{ networkMode: "always" \}\)/,
    );
  });

  it("a card's day is the phone's local calendar day, not UTC", () => {
    expect(cardToday(new Date(2026, 10, 30, 23, 30))).toBe("2026-11-30");
    expect(cardToday(new Date(2026, 0, 1, 0, 10))).toBe("2026-01-01");
  });

  it("a request with no answer is unconfirmed, never 'didn't go through'", () => {
    const s = read("../../../app/pay-split.tsx");
    expect(s).toContain(
      'serviceCode(e) === "payment_unconfirmed" || outcomeOfError(e) === "unknown"',
    );
  });

  it("the credit amount follows a smaller allowance after a refresh", () => {
    const s = read("../../../app/pay-split.tsx");
    expect(s).toContain("nowMax < maxSeen");
  });

  it("a card form that never opened is not called a refusal", () => {
    expect(read("../../../functions/stripe.function.ts")).toContain("opened: false");
    expect(read("../../../app/payment-methods/new.tsx")).toContain("done.opened === false");
  });

  it("the decision bar stays shut after a decision", () => {
    const s = read("../../staff/decision-bar.tsx");
    expect(s).toContain("setDecided(true)");
    expect(s).toContain("busy || decided");
  });

  it("an order row puts the number and date first, so wrapping cuts the kinds line", () => {
    const s = read("../order-row.tsx");
    expect(s.indexOf("order.number")).toBeLessThan(s.indexOf("[kinds, who]"));
  });

  it("claims counts say when the read was capped", () => {
    expect(read("../../staff/me-claims.tsx")).toContain("claims.length >= CLAIMS_READ_CAP");
  });

  it("the refund progress card asks showVatReturned before it says VAT returned (10)", () => {
    expect(read("../refund-progress.tsx")).toContain("showVatReturned(");
  });

  it("a desk order is tried at once, never paused and sent after the cashier left (R6)", () => {
    const s = read("../../../../../../../packages/academorix/api/src/core/react/commerce.tsx");
    expect(s).toMatch(
      /useCreateOrder = \(\) => useCommerceWrite\("createOrder", \{ networkMode: "always" \}\)/,
    );
  });
});
