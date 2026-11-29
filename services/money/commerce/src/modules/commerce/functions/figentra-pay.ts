import { coded } from "../../../../../../lib/errors";

import type { PaymentProvider } from "../services/stripe";

/*
 * The Figentra Pay side of the `PaymentProvider` seam (ACA-1411). Figentra Pay is its own product
 * (products/pay, target 1 Mar 2027) and has no client in this build: no endpoint, no key, no call.
 * The switch (payment-processor.ts) cannot select it until the four 17 Nov conditions are met, so
 * this answer is never reached in practice; if it were, the payment is refused, never sent to
 * Stripe by mistake and never sent anywhere else.
 *
 * When Figentra Pay meets the conditions its client is written here against `PaymentProvider`
 * (direct charges on the academy's account, the platform fee, refunds, saved cards, erasure), with
 * its own fake for `encore test`, before the owner flips the readiness.
 */
export function figentraPayProvider(): PaymentProvider {
  throw coded.failedPrecondition(
    "commerce_figentra_pay_is_not_available",
    "Figentra Pay is not available yet; card payments stay on Stripe",
  );
}
