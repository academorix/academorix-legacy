import { fakeCalls } from "@academorix/backend-kit/fake-recorder";
import { APIError } from "encore.dev/api";

import { fakeProvider, overridePaymentProvider } from "../modules/commerce/services/stripe.service";

/*
 * Stripe (Academorix Pay) fake for `encore test` (provider-fakes brief, step 2): every call to
 * `paymentProvider()` is recorded with its typed request and answered by the deterministic
 * `fakeProvider`. `failNext("card_declined", { method: "createPaymentIntent" })` throws what the
 * REST adapter throws for a Stripe error (`card provider: <code>`).
 * Usage: `const stripe = fakeStripe(); … stripe.assertSent({ method: "refund" }); afterEach(stripe.restore)`.
 */
export function fakeStripe() {
  const fake = fakeCalls("Stripe call", fakeProvider, (code: string) =>
    // Provider trouble (5xx, 429, auth, network) is not a card answer, as in the REST adapter.
    /^(rate_limit|api_error|timeout|network|http_\d+|\d{3})$/.test(code)
      ? APIError.unavailable(`payment provider unavailable: ${code}`)
      : APIError.unavailable(`card provider: ${code}`),
  );
  overridePaymentProvider(fake.impl);
  return { ...fake, restore: () => overridePaymentProvider(null) };
}
