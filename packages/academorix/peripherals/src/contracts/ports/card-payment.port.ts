/**
 * Purpose: the `CardPayment` port: taking a card for a payment our server creates, on the desk's card terminal (a
 *          paired Stripe Bluetooth reader) or on this phone itself (Tap to Pay), and cancelling a collect in progress.
 * Boundary: an interface. No method takes or returns card data, and no secret: `collect` names the order and the
 *           amount the desk shows; the driver asks our server for the payment (whose client secret goes to the
 *           provider's SDK only) and resolves with our payment id, the server's amount and the outcome. The card stays
 *           inside the provider's SDK. Refusals use capability `card_terminal`; a refused location permission is
 *           `permission_denied`. Built by `createPeripherals` under the card terminal's switches.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal; connection tokens and payments come
 *                     from our server); ADR 0052 (the collect and Tap to Pay calls of Stackra's `StripeTerminalBridge`
 *                     in `@stackra/payments`, re-stated here as a port so no payments package is pulled, see NOTICE).
 */
import type { CapabilityResult } from "../types/capability-result.type";
import type { CardPaymentRequest } from "../types/card-payment-request.type";
import type { CollectedPayment } from "../types/collected-payment.type";
import type { PairedTerminal } from "../types/paired-terminal.type";

/**
 * Card payments at the desk.
 *
 * @example
 * const taken = await peripherals.cardPayment.collect({ orderId, amount: { amountMinor: 50_000, currency: "AED" } });
 * if (taken.ok && taken.data.outcome === "succeeded") showReceipt(taken.data.paymentId);
 */
export interface CardPayment {
  /** Whether this phone can take a card itself (Tap to Pay): `true` or `false`, or a refusal when it cannot tell. */
  supportsTapToPay(): Promise<CapabilityResult<boolean>>;

  /** Connects this phone as the desk's reader (Tap to Pay), replacing a reader connected before. */
  connectTapToPay(): Promise<CapabilityResult<PairedTerminal>>;

  /** Takes a card on the connected reader for the order's payment, which our server creates; never retried here. */
  collect(request: CardPaymentRequest): Promise<CapabilityResult<CollectedPayment>>;

  /** Cancels a collect in progress; succeeds when none runs. */
  cancel(): Promise<CapabilityResult>;
}
