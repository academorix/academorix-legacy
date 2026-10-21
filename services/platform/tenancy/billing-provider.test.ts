import { describe, expect, it } from "vitest";

import { checkoutSessionForm } from "./billing-provider";

/* Row 20.13: the Checkout Session turns on Stripe Tax, wallets (dynamic methods) and the trial. */

const base = {
  customerRef: "cus_test",
  priceRef: "price_test",
  tenantId: "ten_01JQTEST",
  plan: "pro" as const,
  interval: "month" as const,
  priceBook: "low",
  billingCountry: "EG",
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/plan",
  idempotencyKey: "k1",
};

describe("checkoutSessionForm", () => {
  it("enables Stripe Tax with a collected billing address and VAT id", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null });
    expect(f.mode).toBe("subscription");
    expect(f["automatic_tax[enabled]"]).toBe("true");
    expect(f.billing_address_collection).toBe("required");
    expect(f["customer_update[address]"]).toBe("auto");
    expect(f["tax_id_collection[enabled]"]).toBe("true");
    expect(f["subscription_data[trial_end]"]).toBeUndefined();
  });

  it("leaves payment methods to Stripe so Apple Pay / Google Pay can show", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null });
    expect(Object.keys(f).some((k) => k.startsWith("payment_method_types"))).toBe(false);
  });

  it("carries the remaining trial and our tenant metadata", () => {
    const end = new Date("2026-11-01T00:00:00Z");
    const f = checkoutSessionForm({ ...base, trialEnd: end });
    expect(f["subscription_data[trial_end]"]).toBe(end.getTime() / 1000);
    expect(f["subscription_data[metadata][tenant_id]"]).toBe(base.tenantId);
    expect(f["metadata[tenant_id]"]).toBe(base.tenantId);
  });

  it("stamps price_book and billing_country on the Subscription for Radar", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null });
    expect(f["subscription_data[metadata][price_book]"]).toBe("low");
    expect(f["subscription_data[metadata][billing_country]"]).toBe("EG");
  });
});
