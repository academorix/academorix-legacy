/**
 * Purpose: `paymentOutcome`, what a collect and confirm answer means for the desk: the intent's status, or the SDK's
 *          error code, read as `succeeded`, `processing`, `declined` or `canceled`; or null when the answer says
 *          nothing about the card (the reader dropped, the SDK refused), which the driver resolves as a refusal.
 * Boundary: pure. Reads the status name or the error code only; never a message, never card data.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal).
 */
import type { CardPaymentOutcome } from "@academorix/peripherals";

import { STRIPE_TERMINAL } from "../constants/stripe-terminal.constant";
import type { NativeTerminalError } from "../types/native-terminal-error.type";
import type { NativeTerminalIntent } from "../types/native-terminal-intent.type";
import { sdkName } from "./sdk-name.function";

/** The outcome of a collect and confirm answer. */
export type CollectOutcome = Exclude<CardPaymentOutcome, "amount_changed">;

/**
 * The outcome of `answer`, or null.
 *
 * @example
 * paymentOutcome({ paymentIntent: { id: "pi_1", status: "SUCCEEDED" } }); // "succeeded"
 * paymentOutcome({ error: { code: "declinedByStripeAPI" } }); // "declined"
 * paymentOutcome({ error: { code: "notConnectedToReader" } }); // null
 */
export function paymentOutcome(answer: {
  readonly paymentIntent?: NativeTerminalIntent;
  readonly error?: NativeTerminalError;
}): CollectOutcome | null {
  if (answer.error !== undefined) {
    const code = sdkName(answer.error.code);
    if (STRIPE_TERMINAL.canceledCodes.some((one) => one === code)) return "canceled";
    if (STRIPE_TERMINAL.declinedCodes.some((one) => one === code)) return "declined";
    return null;
  }
  if (answer.paymentIntent === undefined) return null;
  const status = sdkName(answer.paymentIntent.status);
  if (status === "succeeded") return "succeeded";
  if (status === "processing" || status === "requires_capture") return "processing";
  if (status === "canceled") return "canceled";
  if (status === "requires_payment_method") return "declined";
  return null;
}
