/**
 * What the pay receipt may say. The wallet part of a payment is settled when the request returns; the
 * card part settles later, by the provider's webhook. So a receipt with a card part says "Paid" (and
 * draws the tick) only once the refreshed invoice reads paid; until then it says the payment was
 * received and is being confirmed. Pure, so the rule is tested.
 */
export type ReceiptStatus = "paid" | "confirming" | "unconfirmed";

/**
 * @param byCardMinor the card part of the payment, integer minor units (0 when wallet-only)
 * @param amountDueMinor the invoice's amount still due as the refreshed read says it, or null
 *   while no read has answered yet
 * @param pollsExhausted the confirming polls ran out (two minutes) and the invoice still reads an
 *   amount due: a payment the provider has not confirmed (a slow bank, a failed card, a charge that
 *   is not this one). The receipt then stops saying "confirming" and says it is not confirmed yet.
 *
 * This screen only ever pays the whole amount due (wallet part + card part = amount due), so a
 * confirmed payment always brings the refreshed amount due to zero; there is no part payment here.
 */
export function receiptStatus(
  byCardMinor: number,
  amountDueMinor: number | null,
  pollsExhausted = false,
): ReceiptStatus {
  if (byCardMinor <= 0) return "paid";
  if (amountDueMinor === 0) return "paid";
  return pollsExhausted ? "unconfirmed" : "confirming";
}

// How long the receipt keeps refreshing while it confirms: `src/constants/interface-constants.constant.ts` (MB-13).
export { CONFIRM_POLL_MAX, CONFIRM_POLL_MS } from "@/src/constants/interface-constants.constant";
