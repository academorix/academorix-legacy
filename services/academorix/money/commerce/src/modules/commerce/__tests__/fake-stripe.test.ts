import { afterEach, describe, expect, it } from "vitest";

import { fakeStripe } from "../../../__tests__/fake-stripe";
import { paymentProvider } from "../services/stripe.service";

/* Row 14.25 (provider-fakes brief, step 2): the Stripe fake behind `paymentProvider()`. Fake data only. */

const intent = {
  amountMinor: 5_000,
  currency: "AED",
  paymentMethodRef: "pm_fake_1",
  metadata: { invoice: "inv_test" },
  idempotencyKey: "k1",
};

describe("fakeStripe", () => {
  let stripe: ReturnType<typeof fakeStripe>;
  afterEach(() => stripe.restore());

  it("records typed calls and answers like the fake provider", async () => {
    stripe = fakeStripe();
    const pi = await paymentProvider().createPaymentIntent(intent);
    expect(pi.id).toMatch(/^pi_fake_/);
    expect(pi.status).toBe("processing");
    stripe.assertSent({ method: "createPaymentIntent", params: { amountMinor: 5_000 } });
    stripe.assertNotSent({ method: "refund" });
    stripe.assertSentCount(1);
    expect(stripe.calls("createPaymentIntent")[0]?.currency).toBe("AED");
  });

  it("scripts a decline once, as the REST adapter reports it", async () => {
    stripe = fakeStripe();
    stripe.failNext("card_declined", { method: "createPaymentIntent" });
    await expect(paymentProvider().createPaymentIntent(intent)).rejects.toThrow(
      "card provider: card_declined",
    );
    await expect(paymentProvider().createPaymentIntent(intent)).resolves.toBeTruthy();
    stripe.assertSentCount(1);
  });

  it("restore puts the configured provider back", async () => {
    stripe = fakeStripe();
    stripe.restore();
    await paymentProvider().createCustomer({ accountRef: null, metadata: {}, idempotencyKey: "c" });
    expect(stripe.sent()).toHaveLength(0);
  });
});
