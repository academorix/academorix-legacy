import { describe, expect, it } from "vitest";

import {
  checkoutSessionForm,
  priceForm,
  priceLookupKey,
  topUpSessionForm,
} from "../services/billing-provider.service";

/*
 * Row 20.13: the Checkout Session turns on wallets (dynamic methods) and the trial. No tax on
 * Academorix's own invoices (owner, 2026-11-14: Figentra is not VAT-registered): never Stripe
 * automatic tax, never a tax rate.
 */

/** Any form field that would make Stripe add tax. */
const taxFields = (f: Record<string, unknown>) =>
  Object.keys(f).filter((k) => /automatic_tax|tax_rates|default_tax_rates/.test(k));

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
  it("adds no tax (no automatic tax, no tax rate); still collects the billing address and VAT id", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null });
    expect(f.mode).toBe("subscription");
    expect(taxFields(f)).toEqual([]);
    expect(
      taxFields(checkoutSessionForm({ ...base, trialEnd: new Date("2026-12-01T00:00:00Z") })),
    ).toEqual([]);
    expect(f.billing_address_collection).toBe("required");
    expect(f["customer_update[address]"]).toBe("auto");
    expect(f["tax_id_collection[enabled]"]).toBe("true");
    expect(f["subscription_data[trial_end]"]).toBeUndefined();
  });

  it("charges the price book's own amount: Stripe Adaptive Pricing is off per session", () => {
    expect(checkoutSessionForm({ ...base, trialEnd: null })["adaptive_pricing[enabled]"]).toBe(
      "false",
    );
    expect(
      checkoutSessionForm({ ...base, trialEnd: new Date("2026-12-01T00:00:00Z") })[
        "adaptive_pricing[enabled]"
      ],
    ).toBe("false");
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

  it("anchors a subscription without a trial on the 1st, 00:00:00 UTC via anchor config (D19, M3)", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null, anchorOnFirst: true });
    expect(f).toMatchObject({
      "subscription_data[billing_cycle_anchor_config][day_of_month]": 1,
      "subscription_data[billing_cycle_anchor_config][hour]": 0,
      "subscription_data[billing_cycle_anchor_config][minute]": 0,
      "subscription_data[billing_cycle_anchor_config][second]": 0,
      "subscription_data[proration_behavior]": "create_prorations",
    });
    // No fixed-language note on Checkout's page (the console says it in the academy's language).
    expect(Object.keys(f).some((k) => k.startsWith("custom_text"))).toBe(false);
    // Never a fixed timestamp that a late completion could leave in the past.
    expect(f["subscription_data[billing_cycle_anchor]"]).toBeUndefined();
    // Checkout can't combine a trial with an anchor: a running trial keeps its trial-end anchor.
    const t = checkoutSessionForm({
      ...base,
      trialEnd: new Date("2026-11-20T00:00:00Z"),
      anchorOnFirst: true,
    });
    expect(Object.keys(t).some((k) => k.includes("billing_cycle_anchor"))).toBe(false);
    expect(t["subscription_data[proration_behavior]"]).toBeUndefined();
  });

  it("never anchors a yearly plan: it starts on the purchase day and renews a year later", () => {
    const y = checkoutSessionForm({
      ...base,
      interval: "year",
      trialEnd: null,
      anchorOnFirst: true,
    });
    expect(Object.keys(y).some((k) => k.includes("billing_cycle_anchor"))).toBe(false);
    expect(y["subscription_data[proration_behavior]"]).toBeUndefined();
    expect(Object.keys(y).some((k) => k.startsWith("custom_text"))).toBe(false);
    expect(y["subscription_data[metadata][interval]"]).toBe("year");
  });

  it("stamps price_book and billing_country on the Subscription for Radar", () => {
    const f = checkoutSessionForm({ ...base, trialEnd: null });
    expect(f["subscription_data[metadata][price_book]"]).toBe("low");
    expect(f["subscription_data[metadata][billing_country]"]).toBe("EG");
  });
});

/* Owner decision 2026-11-11 (launch session): subscription prices are before VAT. */
describe("priceForm", () => {
  const p = {
    plan: "pro" as const,
    planName: "Pro",
    interval: "month" as const,
    book: "high",
    version: 1,
    amountMinor: 24_900,
    currency: "AED",
  };

  it("creates the price as a net amount (tax_behavior exclusive); nothing adds tax to it", () => {
    const f = priceForm(p);
    expect(f.tax_behavior).toBe("exclusive");
    expect(f.unit_amount).toBe(24_900);
    expect(f.currency).toBe("aed");
  });

  it("prices an AI top-up pack before VAT too (tax_behavior exclusive on the inline price)", () => {
    const f = topUpSessionForm({
      customerRef: "cus_1",
      tenantId: "ten_1",
      pack: "ai_500",
      credits: 500,
      amountMinor: 24_900,
      currency: "AED",
      purchasedBy: "usr_1",
      successUrl: "https://app.academorix.test/ok",
      cancelUrl: "https://app.academorix.test/no",
      idempotencyKey: "k",
    });
    expect(f["line_items[0][price_data][tax_behavior]"]).toBe("exclusive");
    expect(taxFields(f)).toEqual([]);
    // A pack is charged in the academy's own currency, never converted.
    expect(f["adaptive_pricing[enabled]"]).toBe("false");
    expect(taxFields(priceForm(p))).toEqual([]);
    expect(
      taxFields(
        topUpSessionForm({
          customerRef: "cus_1",
          tenantId: "ten_1",
          pack: "video_10h",
          credits: 5,
          amountMinor: 26_900,
          currency: "AED",
          purchasedBy: "usr_1",
          successUrl: "https://app.academorix.test/ok",
          cancelUrl: "https://app.academorix.test/no",
          idempotencyKey: "k",
          kind: "video_top_up",
        }),
      ),
    ).toEqual([]);
  });

  it("looks prices up by a key that says before VAT, so an older price without it is not reused", () => {
    expect(priceLookupKey(p)).toBe("academorix_pro_month_high_v1_aed_24900_vatex");
    expect(priceForm(p).lookup_key).toBe(priceLookupKey(p));
  });
});
