/**
 * Purpose: `CollectedPayment`, what `CardPayment.collect` resolves with: our payment id, the amount the server asked
 *          for, and the outcome.
 * Boundary: a type only: exactly these three fields, so no card data can ride along (the shared port test checks the
 *           keys). `succeeded` and `processing` settle the invoice when the provider's signed webhook confirms;
 *           `declined` takes nothing; `canceled` was stopped at the desk or by the payer; `amount_changed` touched no
 *           card because the server's amount due differs from the one the desk showed.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal).
 */
import type { MinorMoney } from "./minor-money.type";

/** How a card collect ended. */
export type CardPaymentOutcome =
  | "succeeded"
  | "processing"
  | "declined"
  | "canceled"
  | "amount_changed";

/** A collected (or not collected) card payment. */
export interface CollectedPayment {
  /**
   * Our payment id (`pi_…`). For `amount_changed` it is the payment the server made but no card was collected for
   * (it is never charged), or empty when none was made.
   */
  readonly paymentId: string;

  /** The amount the server asked for. */
  readonly amount: MinorMoney;

  /** How it ended. */
  readonly outcome: CardPaymentOutcome;
}
