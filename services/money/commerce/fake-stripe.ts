import { APIError } from "encore.dev/api";

import { instrumentProvider } from "../../lib/fakes";
import {
  fakeProvider,
  overridePaymentProvider,
  restorePaymentProvider,
  type PaymentProvider,
} from "./stripe";

/*
 * Laravel-style Stripe fake for `encore test` (`Http::fake()` at the card-provider seam): every
 * `PaymentProvider` call is recorded as `{ method, args }` and answered by the deterministic
 * `fakeProvider`, unless scripted. Failures throw what the real provider throws
 * (`APIError.unavailable("card provider: <code>")`).
 *
 *   const stripe = fakeStripe();
 *   stripe.failNext("card_declined", { method: "createPaymentIntent" });
 *   …
 *   stripe.assertSent({ method: "refund", arg: { amountMinor: 2500 } });
 *   afterEach(restoreAllFakes);
 *
 * Webhooks are not faked: sign a payload with `signStripePayload` and post it to the real handler.
 */
export function fakeStripe() {
  const fake = instrumentProvider<PaymentProvider>("stripe", fakeProvider, {
    error: (reason) => APIError.unavailable(`card provider: ${reason}`),
  });
  overridePaymentProvider(fake.provider);
  return { ...fake, restore: restorePaymentProvider };
}
