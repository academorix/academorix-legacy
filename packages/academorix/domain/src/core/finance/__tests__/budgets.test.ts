import { describe, expect, it } from "vitest";

import { BUDGET_PERIOD, budgetVsActual } from "../budgets";

describe("budgetVsActual", () => {
  const budgets = [
    { account: "expense:rent", period: "2026-09", amountMinor: 1_000_00 },
    { account: "expense:rent", period: "2026-10", amountMinor: 1_000_00 },
    { account: "expense:kit", period: "2026-10", amountMinor: 500_00 },
    { account: "expense:kit", period: "2026-12", amountMinor: 9_999_00 }, // outside the period
  ];

  it("sums budgeted months inside the period and lists over-budget categories first", () => {
    const lines = budgetVsActual(
      budgets,
      [
        { account: "expense:kit", amountMinor: 650_00 },
        { account: "expense:rent", amountMinor: 1_800_00 },
        { account: "expense:travel", amountMinor: 300_00 }, // not budgeted → not listed
      ],
      { from: "2026-09-01", to: "2026-10-31" },
    );
    expect(lines).toEqual([
      {
        account: "expense:kit",
        budgetMinor: 500_00,
        actualMinor: 650_00,
        varianceMinor: 150_00,
        over: true,
      },
      {
        account: "expense:rent",
        budgetMinor: 2_000_00,
        actualMinor: 1_800_00,
        varianceMinor: -200_00,
        over: false,
      },
    ]);
  });

  it("a budgeted category with no spend shows zero actual", () => {
    expect(budgetVsActual(budgets, [], { from: "2026-12-15", to: "2026-12-20" })).toEqual([
      {
        account: "expense:kit",
        budgetMinor: 9_999_00,
        actualMinor: 0,
        varianceMinor: -9_999_00,
        over: false,
      },
    ]);
  });

  it("periods are calendar months", () => {
    expect(BUDGET_PERIOD.test("2026-10")).toBe(true);
    expect(BUDGET_PERIOD.test("2026-13")).toBe(false);
    expect(BUDGET_PERIOD.test("2026-10-01")).toBe(false);
  });
});
