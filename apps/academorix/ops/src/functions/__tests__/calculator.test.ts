import assert from "node:assert/strict";
import { test } from "node:test";

import {
  quote,
  quoteText,
  wholeCount,
  type AddOnTerms,
  type RatedLine,
} from "../calculator.function.ts";

/*
 * Real catalogue values (AED, minor units), copied from `@academorix/domain` because this runner
 * cannot import the workspace: Pro 44,900 a month (448,800 for a year in the price book: 44,900
 * x 10 / 12 rounds down to 37,400 a month, times 12), the Branded store app on Business 74,900 a month billed
 * yearly (12 months) with a 290,000 setup, Payroll on Pro 5,900 + 900 per employee past 5 (billed
 * with the plan's interval; yearly = 10 months), Wearables on Pro 500 per connected athlete.
 */
const payroll: AddOnTerms = {
  billing: "plan_interval",
  yearMonths: 10,
  flatMinor: 5_900,
  setupMinor: 0,
};
const brandedApp: AddOnTerms = {
  billing: "year",
  yearMonths: 12,
  flatMinor: 74_900,
  setupMinor: 290_000,
};
const wearables: AddOnTerms = {
  billing: "per_unit_month",
  yearMonths: 10,
  flatMinor: 0,
  setupMinor: 0,
};

const base = { planYearMinor: 448_800, annualMonths: 10 };

test("the plan alone: a month, or the price book's year", () => {
  const lines: RatedLine[] = [{ key: "plan", amountMinor: 44_900 }];
  const month = quote({ ...base, lines, period: "month", addOns: {} });
  assert.equal(month.periodMinor, 44_900);
  assert.equal(month.perYearMinor, 538_800);
  const year = quote({ ...base, lines, period: "year", addOns: {} });
  assert.equal(year.periodMinor, 448_800);
  assert.equal(year.perYearMinor, 448_800);
  assert.equal(year.perMonthMinor, 37_400);
});

test("with no yearly price in the book the plan falls back to the catalogue's months", () => {
  const q = quote({
    lines: [{ key: "plan", amountMinor: 44_900 }],
    period: "year",
    addOns: {},
    planYearMinor: null,
    annualMonths: 10,
  });
  assert.equal(q.periodMinor, 449_000);
});

test("a yearly add-on is twelve months of its price, plus its setup once", () => {
  const q = quote({
    ...base,
    lines: [
      { key: "plan", amountMinor: 109_900 },
      { key: "add_on:branded_app", amountMinor: 74_900 },
    ],
    period: "month",
    addOns: { branded_app: brandedApp },
  });
  assert.deepEqual(
    q.charges.map((c) => [c.key, c.cadence, c.amountMinor]),
    [
      ["plan", "period", 109_900],
      ["add_on:branded_app", "yearly", 898_800],
      ["setup:branded_app", "once", 290_000],
    ],
  );
  assert.equal(q.yearlyMinor, 898_800);
  assert.equal(q.onceMinor, 290_000);
  assert.equal(q.perYearMinor, 109_900 * 12 + 898_800);
});

test("a plan-interval add-on splits its flat price from its per-unit part", () => {
  // 8 employees: 5,900 + 3 x 900 = 8,600 rated for the month.
  const lines: RatedLine[] = [{ key: "add_on:payroll", amountMinor: 8_600 }];
  const year = quote({ ...base, lines, period: "year", addOns: { payroll } });
  assert.equal(year.periodMinor, 59_000);
  assert.equal(year.monthlyMinor, 2_700);
  assert.equal(year.perYearMinor, 59_000 + 2_700 * 12);
  const month = quote({ ...base, lines, period: "month", addOns: { payroll } });
  assert.equal(month.periodMinor, 5_900);
  assert.equal(month.monthlyMinor, 2_700);
});

test("a per-unit add-on is all usage, billed monthly", () => {
  const q = quote({
    ...base,
    lines: [{ key: "add_on:wearables", amountMinor: 5_000 }],
    period: "year",
    addOns: { wearables },
  });
  assert.equal(q.periodMinor, 0);
  assert.equal(q.monthlyMinor, 5_000);
});

test("extra academies and branches go with the plan's interval; athletes are usage", () => {
  const lines: RatedLine[] = [
    { key: "athletes", amountMinor: 3_000 },
    { key: "add_on:extra_branch", amountMinor: 9_900 },
  ];
  const q = quote({ ...base, lines, period: "year", addOns: {} });
  assert.equal(q.monthlyMinor, 3_000);
  assert.equal(q.periodMinor, 9_900 * 10);
});

/*
 * Starter with 150 peak athletes (tolerance 52, AED 300 each past it): 24,900 + 98 x 300 = 54,300
 * a month. Pro bills 44,900 for the same use (tolerance 210, no overage), so the best-price rule
 * fires (adjustment -9,400) and the bill IS Pro's. The screen rates Pro and passes its lines.
 */
test("best-price rule fired: the quote is the next plan's own lines", () => {
  const pro: RatedLine[] = [{ key: "plan", amountMinor: 44_900 }];
  const month = quote({ ...base, lines: pro, period: "month", addOns: {} });
  assert.equal(month.perYearMinor, 538_800);
  const year = quote({ ...base, lines: pro, period: "year", addOns: {} });
  assert.equal(year.perYearMinor, 448_800);
  assert.equal(year.monthlyMinor, 0);
});

test("the adjustment line is refused: a monthly gap between whole bills cannot be scaled", () => {
  assert.throws(() =>
    quote({
      ...base,
      lines: [
        { key: "plan", amountMinor: 24_900 },
        { key: "athletes", amountMinor: 29_400 },
        { key: "best_price_adjustment", amountMinor: -9_400 },
      ],
      period: "year",
      addOns: {},
    }),
  );
});

/*
 * No cap: Starter with 60 peak athletes pays 8 x 300 = 2,400 over (27,300 a month, below Pro's
 * 44,900). Starter's year in the price book is 248,400 (24,900 x 10 / 12 = 20,750, rounded down to
 * 20,700, times 12); the overage is usage, billed every month.
 */
test("no cap: the plan's year from the book plus athlete overage at twelve months", () => {
  const lines: RatedLine[] = [
    { key: "plan", amountMinor: 24_900 },
    { key: "athletes", amountMinor: 2_400 },
  ];
  const month = quote({ ...base, lines, period: "month", addOns: {} });
  assert.equal(month.perYearMinor, 24_900 * 12 + 2_400 * 12);
  const year = quote({ ...base, lines, period: "year", planYearMinor: 248_400, addOns: {} });
  assert.equal(year.periodMinor, 248_400);
  assert.equal(year.monthlyMinor, 2_400);
  assert.equal(year.perYearMinor, 248_400 + 2_400 * 12);
});

test("no lines is a zero quote", () => {
  const q = quote({ ...base, lines: [], period: "year", addOns: {} });
  assert.equal(q.perYearMinor, 0);
  assert.equal(q.perMonthMinor, 0);
});

test("counts are whole numbers of at least the minimum", () => {
  assert.equal(wholeCount(Number.NaN, 1), 1);
  assert.equal(wholeCount(-4), 0);
  assert.equal(wholeCount(2.9), 2);
  assert.equal(wholeCount(0, 1), 1);
});

test("the copied quote lays out heading, usage, charges and totals in order", () => {
  const text = quoteText({
    heading: "Pro plan · Monthly · AED",
    usage: "40 athletes",
    rows: [
      { label: "Pro plan", detail: "Each month", value: "AED 449.00" },
      { label: "Payroll", value: "AED 59.00" },
    ],
    totals: [{ label: "Total each month", value: "AED 508.00" }],
    footnotes: ["No discount applied."],
  });
  assert.equal(
    text,
    [
      "Pro plan · Monthly · AED",
      "40 athletes",
      "",
      "- Pro plan (Each month): AED 449.00",
      "- Payroll: AED 59.00",
      "",
      "- Total each month: AED 508.00",
      "",
      "No discount applied.",
    ].join("\n"),
  );
});

test("a copied quote without footnotes ends at the totals", () => {
  const text = quoteText({
    heading: "H",
    usage: "U",
    rows: [],
    totals: [{ label: "T", value: "0" }],
  });
  assert.equal(text, ["H", "U", "", "", "- T: 0"].join("\n"));
});
