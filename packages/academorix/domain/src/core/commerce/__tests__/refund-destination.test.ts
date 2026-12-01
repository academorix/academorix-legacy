import { describe, expect, it } from "vitest";

import {
  disputeFundsEntries,
  refundPaidOutEntries,
  refundToPayoutEntries,
  assertBalanced,
  resolveRefundDestination,
  type PaidByChannel,
} from "../index";

const none: PaidByChannel = { card: 0, cash: 0, bank_transfer: 0, card_terminal: 0 };

describe("refund destinations never promise money that was not captured that way", () => {
  it("card is allowed only up to what the card captured", () => {
    expect(resolveRefundDestination("card", 5_000, { ...none, card: 5_000 }).problem).toBeNull();
    expect(resolveRefundDestination("card", 5_001, { ...none, card: 5_000 }).problem).toMatch(
      /by card/,
    );
    expect(resolveRefundDestination("card", 100, { ...none, cash: 10_000 }).problem).toMatch(
      /by card/,
    );
  });

  it("original follows the way the invoice was paid, else wallet credit", () => {
    expect(resolveRefundDestination("original", 100, { ...none, card: 500 }).destination).toBe(
      "card",
    );
    expect(resolveRefundDestination("original", 100, { ...none, cash: 500 }).destination).toBe(
      "cash",
    );
    expect(
      resolveRefundDestination("original", 100, { ...none, bank_transfer: 500 }).destination,
    ).toBe("bank_transfer");
    expect(
      resolveRefundDestination("original", 100, { ...none, card_terminal: 500 }).destination,
    ).toBe("card_terminal");
    // Paid by wallet, or in two channels none of which covers it: wallet credit, never a false card refund.
    expect(resolveRefundDestination("original", 100, none)).toEqual({
      destination: "wallet",
      problem: null,
    });
    expect(
      resolveRefundDestination("original", 600, { ...none, card: 300, cash: 300 }).destination,
    ).toBe("wallet");
  });

  it("wallet is always allowed", () => {
    expect(resolveRefundDestination("wallet", 9_999, none).problem).toBeNull();
  });

  it("the payout postings balance and clear the liability exactly", () => {
    const owed = refundToPayoutEntries(10_000, 500, "AED");
    assertBalanced(owed);
    expect(owed.find((e) => e.account === "refunds_payable")?.amountMinor).toBe(-10_500);
    const paid = refundPaidOutEntries(10_500, "AED", "cash_desk");
    assertBalanced(paid);
    const net = [...owed, ...paid]
      .filter((e) => e.account === "refunds_payable")
      .reduce((s, e) => s + e.amountMinor, 0);
    expect(net).toBe(0);
  });

  it("dispute funds post out and reverse on a win", () => {
    assertBalanced(disputeFundsEntries(5_000, "AED"));
    const back = disputeFundsEntries(5_000, "AED", true);
    assertBalanced(back);
    expect(back.find((e) => e.account === "cash")?.amountMinor).toBe(5_000);
  });
});
