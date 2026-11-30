import { describe, expect, it } from "vitest";

import {
  canonicalArgs,
  confirmationMatches,
  type ConfirmBinding,
} from "../../chat/functions/confirm-rule.function";
import {
  bookingFromSubject,
  bookingSubject,
  quoteAmount,
  sameCharge,
  type QuoteForText,
} from "../functions/booking-rule.function";

/*
 * The booking write binds the amount the approval card showed (safety review 2026-11-12): a
 * token for "Pay as you go: AED 50" doesn't approve AED 60, and the write compares the bound
 * amount with a fresh quote.
 */

const booking = {
  sessionId: "evt_1",
  athleteId: "ath_1",
  paygAuthorized: true,
  promoCode: null,
};
const payg = (amountMinor: number): QuoteForText => ({
  funded: true,
  quote: {
    source: "payg",
    reason: null,
    units: 1,
    amountMinor,
    currency: "AED",
    remainingAfter: 0,
    cancelDeadline: "2026-11-20T09:00:00Z",
    listMinor: null,
    promotionMessage: null,
  },
});

describe("booking confirmation binding", () => {
  it("binds the quoted amount and currency; round-trips through the subject", () => {
    const subject = bookingSubject(booking, quoteAmount(payg(5000)));
    expect(subject).toMatchObject({ quotedAmountMinor: 5000, quotedCurrency: "AED" });
    expect(bookingFromSubject(subject)).toEqual({
      booking,
      quoted: { amountMinor: 5000, currency: "AED" },
    });
    // Nothing charged (plan sessions, credits, an unfunded academy): bound as null.
    const free = bookingSubject(booking, quoteAmount({ funded: false, quote: null }));
    expect(free).toMatchObject({ quotedAmountMinor: null, quotedCurrency: null });
    expect(bookingFromSubject(free).quoted).toBeNull();
  });

  it("a token issued for one price doesn't match the same booking at another price", () => {
    const binding = (amountMinor: number): ConfirmBinding => ({
      channel: "mcp",
      tool: "book_session",
      args: canonicalArgs(booking),
      subject: canonicalArgs(bookingSubject(booking, quoteAmount(payg(amountMinor)))),
    });
    const stored = {
      ...binding(5000),
      turnId: null,
      toolCallId: null,
      expiresAt: Date.now() + 60_000,
    };
    expect(confirmationMatches(stored, binding(5000), Date.now())).toBe(true);
    expect(confirmationMatches(stored, binding(6000), Date.now())).toBe(false);
  });

  it("sameCharge: both nothing, or the same amount and currency", () => {
    const aed = (n: number) => ({ amountMinor: n, currency: "AED" });
    expect(sameCharge(null, null)).toBe(true);
    expect(sameCharge(aed(5000), aed(5000))).toBe(true);
    expect(sameCharge(aed(5000), aed(6000))).toBe(false);
    expect(sameCharge(aed(5000), { amountMinor: 5000, currency: "USD" })).toBe(false);
    expect(sameCharge(aed(5000), null)).toBe(false);
    expect(sameCharge(null, aed(5000))).toBe(false);
  });
});
