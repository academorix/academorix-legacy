/*
 * Where a staff refund can go, from how the order was paid (review finding 5: the server refuses a
 * card refund on a desk-paid invoice). Pure, so `scripts/__tests__/money-follow-ups.test.mjs` runs it.
 */

export const DESTINATION_KEY = {
  original: "console.money.refund.dest.original",
  card: "console.commerce.refunds.flow.card",
  wallet: "console.commerce.refunds.flow.wallet",
  cash: "console.money.refund.dest.cash",
  bank_transfer: "console.money.refund.dest.bankTransfer",
  card_terminal: "console.money.refund.dest.cardTerminal",
} as const;

/**
 * The destinations to offer for an order, from how it was paid: card only when a card payment
 * exists, the desk channels (cash, bank transfer, terminal: paid out by hand) only when something
 * was taken at the desk, wallet credit always. Unknown (still loading) offers the safe two. The
 * server still checks the amount against each channel.
 */
export function refundDestinationOptions(
  paidCardMinor: number | null,
  paidDeskMinor: number | null,
): (keyof typeof DESTINATION_KEY)[] {
  const out: (keyof typeof DESTINATION_KEY)[] = ["original"];
  if (paidCardMinor !== null && paidCardMinor > 0) out.push("card");
  if (paidDeskMinor !== null && paidDeskMinor > 0)
    out.push("cash", "bank_transfer", "card_terminal");
  out.push("wallet");
  return out;
}
