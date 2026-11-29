import { describe, expect, it } from "vitest";

import {
  cashChangeMinor,
  cashOutBlocker,
  checkTillClose,
  isTillCardPayment,
  receiptNumber,
  TILL_PAYMENT_METHODS,
  tillReviewBlocker,
  tillTotals,
} from "../till";

const moves = [
  { kind: "cash_in" as const, method: null, amountMinor: 5_000 },
  { kind: "cash_out" as const, method: null, amountMinor: 2_000 },
  { kind: "payment" as const, method: "cash" as const, amountMinor: 15_000 },
  { kind: "payment" as const, method: "card_terminal" as const, amountMinor: 30_000 },
];

describe("till", () => {
  it("expects float + cash in − cash out + cash payments; card never hits the drawer", () => {
    const t = tillTotals(20_000, moves);
    expect(t).toMatchObject({
      cashTakenMinor: 15_000,
      cardTakenMinor: 30_000,
      payments: 2,
      expectedCashMinor: 38_000,
    });
  });

  it("a card-on-file charge is a card line too, never cash in the drawer (ACA-2442)", () => {
    const t = tillTotals(20_000, [
      ...moves,
      { kind: "payment" as const, method: "card_on_file" as const, amountMinor: 12_500 },
    ]);
    expect(t).toMatchObject({
      cashTakenMinor: 15_000,
      cardTakenMinor: 42_500,
      payments: 3,
      expectedCashMinor: 38_000,
    });
    expect(isTillCardPayment("card_on_file")).toBe(true);
    expect(isTillCardPayment("card_terminal")).toBe(true);
    expect(isTillCardPayment("cash")).toBe(false);
    expect(isTillCardPayment(null)).toBe(false);
    expect(TILL_PAYMENT_METHODS).toContain("card_on_file");
  });

  it("closes clean on an exact count; asks why on any variance; reviews over the threshold", () => {
    const totals = tillTotals(20_000, moves);
    expect(checkTillClose({ totals, countedMinor: 38_000, reason: null })).toEqual({
      expectedCashMinor: 38_000,
      varianceMinor: 0,
      needsReview: false,
      blocker: null,
    });
    const short = checkTillClose({ totals, countedMinor: 37_500, reason: "" });
    expect(short).toMatchObject({ varianceMinor: -500, needsReview: false });
    expect(short.blocker).toMatch(/why/);
    const over = checkTillClose({ totals, countedMinor: 36_000, reason: "change error" });
    expect(over).toMatchObject({ varianceMinor: -2_000, needsReview: true, blocker: null });
    expect(checkTillClose({ totals, countedMinor: -1, reason: null }).blocker).toBeTruthy();
  });

  it("refuses a cash out beyond the drawer, and self-review", () => {
    expect(cashOutBlocker(tillTotals(1_000, []), 1_001)).toBeTruthy();
    expect(cashOutBlocker(tillTotals(1_000, []), 1_000)).toBeNull();
    expect(
      tillReviewBlocker({ status: "pending_review", cashierUserId: "u1", reviewerUserId: "u1" }),
    ).toBeTruthy();
    expect(
      tillReviewBlocker({ status: "pending_review", cashierUserId: "u1", reviewerUserId: "u2" }),
    ).toBeNull();
    expect(tillReviewBlocker({ status: "open", cashierUserId: "u1", reviewerUserId: "u2" })).toBe(
      "This till isn't waiting for a review",
    );
  });

  it("numbers receipts", () => {
    expect(receiptNumber(42)).toBe("R-000042");
    expect(receiptNumber(7, "DXB-R")).toBe("DXB-R-000007");
  });
});

describe("cashChangeMinor", () => {
  it("hands back tendered − due", () => {
    expect(cashChangeMinor(15_000, 20_000)).toBe(5_000);
    expect(cashChangeMinor(15_000, 15_000)).toBe(0);
  });
  it("is null when the cash doesn't cover the amount due or isn't whole", () => {
    expect(cashChangeMinor(15_000, 10_000)).toBeNull();
    expect(cashChangeMinor(15_000, 15_000.5)).toBeNull();
  });
});
