import PaySplit from "../pay-split";

/**
 * F6 — pay an invoice (payer only; the server re-checks D5): wallet credit first, then a saved
 * card or Stripe's PaymentSheet in test mode, or a clear "card payments aren't set up" note.
 * The whole flow is `pay-split`, which reads the same `invoiceId` param. A native formSheet
 * route: a HeroUI BottomSheet portal renders beneath screens pushed on the native stack, so
 * sheets over pushed screens are routes.
 */
export default PaySplit;
