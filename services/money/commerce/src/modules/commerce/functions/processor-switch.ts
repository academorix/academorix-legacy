import { settings } from "~encore/clients";

import { createPlatformValue } from "../../../../../../lib/platform-value";
import {
  DEFAULT_PAYMENT_PROCESSOR,
  effectivePaymentProcessor,
  PAYMENT_PROCESSOR_KEY,
  type PaymentProcessorId,
} from "../../payment/functions/payment-processor";

/*
 * The processor in force (`payments.processor`, Ops > Platform settings; the rules are in
 * payment-processor.ts): the platform setting, with Stripe as the seed and the fallback. Read by
 * `paymentProviderFor` (stripe.ts) on every academy payment; a minute's cache per process.
 */
const processor = createPlatformValue<PaymentProcessorId>(
  (keys) => settings.platformValues({ keys }),
  PAYMENT_PROCESSOR_KEY,
  (stored) => effectivePaymentProcessor(stored),
  DEFAULT_PAYMENT_PROCESSOR,
);

/**
 * The processor payments use. The readiness rule is applied again here, so a pinned or cached
 * `figentra_pay` still answers Stripe while any of the four conditions is unmet.
 */
export async function paymentProcessor(): Promise<PaymentProcessorId> {
  return effectivePaymentProcessor(await processor.value());
}

/** Test seam (`encore test` only): pin the stored value, `undefined` to read the setting again. */
export const paymentProcessorForTest = processor.pin;
