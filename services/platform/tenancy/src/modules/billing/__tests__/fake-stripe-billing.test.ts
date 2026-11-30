import { afterEach, describe, expect, it } from "vitest";

import { billingProvider } from "../services/billing-provider.service";
import { fakeStripeBilling } from "../../../__tests__/fake-stripe-billing";

/* Row 14.25 (provider-fakes brief, step 2): the Stripe Billing fake behind `billingProvider()`. */

describe("fakeStripeBilling", () => {
  let billing: ReturnType<typeof fakeStripeBilling>;
  afterEach(() => billing.restore());

  it("records typed calls and scripts a failure once", async () => {
    billing = fakeStripeBilling();
    billing.failNext("resource_missing", { method: "createCustomer" });
    const p = billingProvider()!;
    await expect(
      p.createCustomer({
        tenantId: "t1",
        name: "Test Academy",
        priceBook: "high",
        billingCountry: "AE",
        idempotencyKey: "billing-customer:t1",
      }),
    ).rejects.toThrow("billing provider: resource_missing");
    expect(
      await p.createCustomer({
        tenantId: "t1",
        name: "Test Academy",
        priceBook: "high",
        billingCountry: "AE",
        idempotencyKey: "billing-customer:t1",
      }),
    ).toMatch(/^cus_fake_/);
    billing.assertSent({ method: "createCustomer", params: { tenantId: "t1" } });
    billing.assertSentCount(1);
    expect(billing.calls("createCustomer")).toEqual([
      {
        tenantId: "t1",
        name: "Test Academy",
        priceBook: "high",
        billingCountry: "AE",
        idempotencyKey: "billing-customer:t1",
      },
    ]);
  });
});
