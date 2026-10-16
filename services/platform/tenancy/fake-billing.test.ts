import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { billingProvider, fakeBillingProvider } from "./billing-provider";
import { fakeBilling } from "./fake-billing";

describe("fakeBilling", () => {
  afterEach(restoreAllFakes);

  it("records calls and answers like the deterministic billing provider", async () => {
    const billing = fakeBilling();
    const p = billingProvider()!;
    const customer = await p.createCustomer({ tenantId: "ten_x", name: "Elite" });
    expect(customer).toBe(
      await fakeBillingProvider.createCustomer({ tenantId: "ten_x", name: "Elite" }),
    );
    billing.assertSent({ method: "createCustomer", arg: { tenantId: "ten_x" } });
    billing.assertSentCount(1);
  });

  it("failNext fails one call like the provider does, then recovers", async () => {
    const billing = fakeBilling();
    billing.failNext("card_declined", { method: "createCustomer" });
    await expect(
      billingProvider()!.createCustomer({ tenantId: "ten_x", name: "E" }),
    ).rejects.toThrow(/card_declined/);
    await expect(
      billingProvider()!.createCustomer({ tenantId: "ten_x", name: "E" }),
    ).resolves.toMatch(/^cus_fake_/);
  });

  it("restore returns the environment's own selection", () => {
    const billing = fakeBilling();
    billing.restore();
    expect(billingProvider()).toBe(fakeBillingProvider);
  });
});
