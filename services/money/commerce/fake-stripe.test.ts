import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { APIError } from "encore.dev/api";
import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { fakeStripe } from "./fake-stripe";
import { fakeProvider, overridePaymentProvider, paymentProvider } from "./stripe";
import { handleStripeWebhook } from "./webhook";

const intent = {
  amountMinor: 2500,
  currency: "AED",
  paymentMethodRef: null,
  metadata: { invoice_id: "inv_x" },
  idempotencyKey: "k-1",
};

describe("fakeStripe", () => {
  afterEach(restoreAllFakes);

  it("records every provider call and answers like the deterministic fake", async () => {
    const stripe = fakeStripe();
    const pi = await paymentProvider().createPaymentIntent(intent);
    expect(pi).toEqual(await fakeProvider.createPaymentIntent(intent));
    await paymentProvider().refund({
      paymentIntentRef: pi.id,
      amountMinor: 1000,
      accountRef: null,
      metadata: {},
      idempotencyKey: "r-1",
    });
    stripe.assertSent({ method: "createPaymentIntent", arg: { amountMinor: 2500 } });
    stripe.assertSent({ method: "refund", arg: { amountMinor: 1000 } });
    stripe.assertNotSent({ method: "refund", arg: { amountMinor: 999 } });
    stripe.assertSentCount(1, { method: "refund" });
    expect(paymentProvider().name).toBe("fake");
  });

  it("failNext throws what the real provider throws, once", async () => {
    const stripe = fakeStripe();
    stripe.failNext("card_declined", { method: "createPaymentIntent" });
    const err = await paymentProvider()
      .createPaymentIntent(intent)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(APIError);
    expect((err as APIError).message).toBe("card provider: card_declined");
    await expect(paymentProvider().createPaymentIntent(intent)).resolves.toMatchObject({
      status: "requires_payment_method",
    });
    stripe.assertSentCount(1);
  });

  it("respondWith scripts an answer (a settled intent, a decline status)", async () => {
    const stripe = fakeStripe();
    stripe.respondWith("createPaymentIntent", async () => ({
      id: "pi_scripted",
      clientSecret: null,
      status: "succeeded",
    }));
    expect(await paymentProvider().createPaymentIntent(intent)).toMatchObject({
      id: "pi_scripted",
      status: "succeeded",
    });
  });

  it("restore puts the real selection back", () => {
    const stripe = fakeStripe();
    stripe.restore();
    // `encore test` has no key: the built-in deterministic provider, not the instrumented one.
    expect(paymentProvider()).toBe(fakeProvider);
  });

  it("webhooks stay real: a signed payload is verified by the production handler", async () => {
    fakeStripe();
    const secret = "whsec_sentinel-test-1a2b3c-never-printed";
    const body = JSON.stringify({ id: "evt_1", type: "ping", data: { object: { id: "x" } } });
    const ok = await handleStripeWebhook(body, signStripePayload(body, secret), secret);
    expect(ok.status).toBe(200);
    const bad = await handleStripeWebhook(body, signStripePayload(body, "whsec_other"), secret);
    expect(bad.status).toBe(400);
  });

  it("overridePaymentProvider takes any PaymentProvider", async () => {
    overridePaymentProvider({ ...fakeProvider, name: "fake" });
    expect(paymentProvider().name).toBe("fake");
  });
});
