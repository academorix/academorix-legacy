/**
 * Purpose: `DeskTerminalServer`, what the Stripe Terminal drivers ask our server for: a connection token, the reader
 *          location, and a card-present payment for an order (our StripeTerminalServer in services/money/commerce).
 * Boundary: a type only. The desk hardware home binds it to the `use*` mutation and query hooks of
 *           `@academorix/api/react` (each write with an idempotency key); the app holds no Stripe key, account or
 *           location of its own. Each call rejects when the server refuses (switch off, Terminal not offered in the
 *           academy's country, no location); a rejection is never answered with a stored value.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (tenant-scoped server, the app holds no key); ADR 0052 (Stackra's
 *                     `StripeTerminalServer` port, plus `startPayment`, see NOTICE).
 */
import type { StartedTerminalPayment } from "./started-terminal-payment.type";

/** Our server, as the Stripe Terminal drivers reach it. */
export interface DeskTerminalServer {
  /** A fresh connection token for the SDK (a short-lived `pst_…` secret, used once). */
  connectionToken(): Promise<string>;

  /** The Stripe location (`tml_…`) the academy's reader connects at. */
  locationId(): Promise<string>;

  /** Starts the card-present payment for `orderId`'s amount due. */
  startPayment(orderId: string): Promise<StartedTerminalPayment>;
}
