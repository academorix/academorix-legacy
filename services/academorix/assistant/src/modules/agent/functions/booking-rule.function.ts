import { formatMoney, money, type Money } from "@academorix/domain";

/*
 * The booking write's pure rules (agent/tools/billing.ts, mcp/billing-tools.ts): what the approval card shows
 * from scheduling's quote, and what a confirmation is bound to. The amount the card showed is
 * part of the binding, and the write compares it with a fresh quote (PRICE_CHANGED), so a press
 * approves that price only. Pure.
 */

/** The parts of scheduling's booking quote the preview reads. */
export interface QuoteForText {
  funded: boolean;
  quote: {
    source: string;
    reason: string | null;
    units: number;
    amountMinor: number | null;
    currency: string | null;
    remainingAfter: number;
    cancelDeadline: string;
    listMinor: number | null;
    promotionMessage: string | null;
  } | null;
}

export const quoteText = (q: QuoteForText): string => {
  if (!q.funded || !q.quote)
    return "This academy takes bookings without using plan or pack sessions: booking only takes a place.";
  const c = q.quote;
  const deadline = `Cancel before ${c.cancelDeadline} to get it back.`;
  if (c.source === "none")
    return c.reason === "payg_not_allowed"
      ? "No plan or pack sessions cover it; it can be booked pay-as-you-go only if the payer agrees."
      : "No plan or pack sessions cover this session, and it can't be paid as you go.";
  if (c.source === "payg" && c.amountMinor !== null && c.currency) {
    const parts = [`Pay as you go: ${formatMoney(money(c.amountMinor, c.currency))}`];
    if (c.listMinor !== null && c.listMinor !== c.amountMinor)
      parts.push(`(list ${formatMoney(money(c.listMinor, c.currency))})`);
    if (c.promotionMessage) parts.push(`— code not applied: ${c.promotionMessage}`);
    return `${parts.join(" ")}. ${deadline}`;
  }
  return `Paid from ${c.source === "allowance" ? "the plan's sessions" : "pack sessions"}: ${c.units} session${c.units === 1 ? "" : "s"}, ${c.remainingAfter} left after. ${deadline}`;
};

/** What a payg booking would charge, in integer minor units (null when nothing is charged). */
export const quoteAmount = (q: QuoteForText): Money | null =>
  q.funded && q.quote?.source === "payg" && q.quote.amountMinor !== null && q.quote.currency
    ? money(q.quote.amountMinor, q.quote.currency)
    : null;

export interface BookingArgs {
  sessionId: string;
  athleteId: string;
  paygAuthorized: boolean;
  promoCode: string | null;
}

/**
 * What a booking confirmation is bound to (record ids, canonical in confirmations.ts) and the
 * amount the person saw on the card (`quoteAmount`, null when nothing is charged): a press
 * approves that price only.
 */
export const bookingSubject = (b: BookingArgs, quoted: Money | null): Record<string, unknown> => ({
  sessionId: b.sessionId,
  athleteId: b.athleteId,
  paygAuthorized: b.paygAuthorized,
  promoCode: b.promoCode,
  quotedAmountMinor: quoted?.amountMinor ?? null,
  quotedCurrency: quoted?.currency ?? null,
});

/** The booking and the approved amount back from a bound subject (the chat agent's run). */
export function bookingFromSubject(subject: Record<string, unknown>): {
  booking: BookingArgs;
  quoted: Money | null;
} {
  const amount = subject.quotedAmountMinor;
  const currency = subject.quotedCurrency;
  return {
    booking: {
      sessionId: String(subject.sessionId ?? ""),
      athleteId: String(subject.athleteId ?? ""),
      paygAuthorized: subject.paygAuthorized === true,
      promoCode: typeof subject.promoCode === "string" ? subject.promoCode : null,
    },
    quoted:
      Number.isInteger(amount) && typeof currency === "string"
        ? money(amount as number, currency)
        : null,
  };
}

export const PRICE_CHANGED =
  "The price changed since the card was shown, so nothing was booked. Ask again to see the new price.";

/** Whether two quoted amounts are the same charge (both nothing, or the same Money). */
export const sameCharge = (x: Money | null, y: Money | null): boolean =>
  x === null || y === null ? x === y : x.amountMinor === y.amountMinor && x.currency === y.currency;
