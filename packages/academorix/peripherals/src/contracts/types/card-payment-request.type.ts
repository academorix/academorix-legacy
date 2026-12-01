/**
 * Purpose: `CardPaymentRequest`, what a screen hands `CardPayment.collect`: the order to take a card for and the
 *          amount the desk shows the payer.
 * Boundary: a type only; ids and money, never a card field and never a secret. The amount is a check, not an order:
 *           the server's amount due decides, and a driver resolves `amount_changed` without touching the card when the
 *           two differ.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal; money in integer minor units).
 */
import type { MinorMoney } from "./minor-money.type";

/** A card payment to take. */
export interface CardPaymentRequest {
  /** Our order id (`ord_…`) whose invoice is paid. */
  readonly orderId: string;

  /** The amount the desk shows, in minor units. */
  readonly amount: MinorMoney;
}
