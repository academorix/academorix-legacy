/**
 * Purpose: `StartedTerminalPayment`, what our server answers when the desk starts a card-present payment
 *          (`POST /commerce/admin/orders/:id/terminal-payment`): our payment id, its client secret and its amount.
 * Boundary: a type only, internal to this module and the desk hardware home: the client secret goes to the SDK's
 *           `collectAndConfirm` and nowhere else (never through the `CardPayment` port, never logged or stored).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (payments come from our server; card data only inside Stripe Terminal).
 */
import type { MinorMoney } from "@academorix/peripherals";

/** A card-present payment our server started. */
export interface StartedTerminalPayment {
  /** Our payment intent id (`pi_…`). */
  readonly paymentId: string;
  /** The intent's client secret, for the SDK only. */
  readonly clientSecret: string;
  /** The invoice's amount due, as the server read it. */
  readonly amount: MinorMoney;
}
