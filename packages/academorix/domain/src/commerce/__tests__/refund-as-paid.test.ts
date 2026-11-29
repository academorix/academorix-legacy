import { describe, expect, it } from "vitest";

import { planRefundAsPaid, refundWaysAsPaid, type PaidByChannel } from "../index";

/*
 * N6-7: a refund goes back the way it was paid by default, never more than is still refundable,
 * and a way that cannot take it is refused with what is allowed instead (never silently another way).
 */

const none: PaidByChannel = { card: 0, cash: 0, bank_transfer: 0, card_terminal: 0 };
const plan = (amountMinor: number, refundableMinor: number, channelLeft: PaidByChannel, x = {}) =>
  planRefundAsPaid({ amountMinor, refundableMinor, channelLeft, currency: "AED", ...x });

describe("the ways an invoice was paid", () => {
  it("lists each channel capped by what is still refundable, and the wallet-paid rest", () => {
    expect(refundWaysAsPaid(10_000, { ...none, card: 6_000 })).toEqual([
      { destination: "card", leftMinor: 6_000 },
      { destination: "wallet", leftMinor: 4_000 },
    ]);
    // 3,000 of a 10,000 card payment already went to wallet credit: the card can take the 7,000 left.
    expect(refundWaysAsPaid(7_000, { ...none, card: 10_000 })).toEqual([
      { destination: "card", leftMinor: 7_000 },
    ]);
    expect(refundWaysAsPaid(0, { ...none, cash: 5_000 })).toEqual([]);
  });
});

describe("a refund the way it was paid", () => {
  it("a full refund of a card payment goes back to the card", () => {
    expect(plan(10_000, 10_000, { ...none, card: 10_000 })).toMatchObject({
      ok: true,
      destination: "card",
    });
  });

  it("a partial refund follows the one way that can take it", () => {
    expect(plan(2_500, 10_000, { ...none, cash: 10_000 })).toMatchObject({
      ok: true,
      destination: "cash",
    });
    expect(plan(2_500, 10_000, { ...none, bank_transfer: 10_000 })).toMatchObject({
      destination: "bank_transfer",
    });
    expect(plan(2_500, 10_000, { ...none, card_terminal: 10_000 })).toMatchObject({
      destination: "card_terminal",
    });
    // Paid from wallet credit: it goes back to the wallet.
    expect(plan(2_500, 10_000, none)).toMatchObject({ ok: true, destination: "wallet" });
  });

  it("never more than is still refundable, and says how much is", () => {
    const p = plan(10_001, 10_000, { ...none, card: 10_000 });
    expect(p).toMatchObject({ ok: false, reason: "over_refundable" });
    expect(!p.ok && p.problem).toMatch(/AED\s?100\.00 is still refundable/);
    expect(plan(1, 0, none)).toMatchObject({ ok: false, reason: "nothing_to_refund" });
    // A full refund of a fully refunded record asks for 0: still "nothing left", not a bad amount.
    expect(plan(0, 0, none)).toMatchObject({
      ok: false,
      reason: "nothing_to_refund",
      problem: "Nothing left to refund",
    });
  });

  it("integer minor units only", () => {
    expect(plan(10.5, 10_000, { ...none, card: 10_000 })).toMatchObject({
      ok: false,
      reason: "invalid_amount",
    });
    expect(plan(0, 10_000, { ...none, card: 10_000 })).toMatchObject({ reason: "invalid_amount" });
    expect(plan(-5, 10_000, { ...none, card: 10_000 })).toMatchObject({ reason: "invalid_amount" });
  });

  it("refuses a split payment no single way can take, and names what is allowed", () => {
    const p = plan(8_000, 10_000, { ...none, card: 5_000, cash: 5_000 });
    expect(p).toMatchObject({ ok: false, reason: "no_single_way" });
    if (p.ok) throw new Error("expected a refusal");
    expect(p.problem).toMatch(/by card/);
    expect(p.problem).toMatch(/in cash/);
    expect(p.problem).toMatch(/wallet credit/);
    expect(p.alternatives).toEqual([
      { destination: "card", leftMinor: 5_000 },
      { destination: "cash", leftMinor: 5_000 },
      { destination: "wallet", leftMinor: 8_000 },
    ]);
  });

  it("refuses a card amount the card provider won't take, offering wallet credit", () => {
    const p = planRefundAsPaid({
      amountMinor: 1_005,
      refundableMinor: 10_000,
      channelLeft: { ...none, card: 10_000 },
      currency: "KWD",
      cardAmountProblem: "Card payments in KWD must end in 0.",
    });
    expect(p).toMatchObject({ ok: false, reason: "card_cannot_take_amount" });
    if (p.ok) throw new Error("expected a refusal");
    expect(p.alternatives).toEqual([{ destination: "wallet", leftMinor: 1_005 }]);
  });
});
