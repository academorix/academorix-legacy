/**
 * Guardrail (row 20.40): the pricing document (seeded to Sanity) agrees with the plan catalogue the
 * backend enforces — plan ids, limits, storage, payment fee and the AED / SAR / Gulf amounts of the price
 * book version in force (`PRICE_BOOK_VERSIONS`). USD is authored on the page (AED peg), not checked.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const D = "../../../packages/academorix/domain/src";
const { ACADEMY_PLAN_IDS, ACADEMY_PLANS } = await import(`${D}/academy-plans.ts`);
const { priceBookVersionAt, quotedPeriodMinor } = await import(`${D}/price-books.ts`);
const { PLAN_CATALOGUE } = await import(`${D}/pricing-catalogue.ts`);
const { PRICING_PAGES } = await import("../lib/marketing/content/docs/pricing.ts");

const section = PRICING_PAGES.flatMap((p) => p.sections).find((s) => s._type === "pricingPlans");
const plans = section?.plans ?? [];
const book = priceBookVersionAt(new Date());

test("the pricing document lists exactly the catalogue's plans, in order", () => {
  assert.deepEqual(
    plans.map((p) => p.id),
    [...ACADEMY_PLAN_IDS],
  );
});

for (const plan of plans) {
  const def = ACADEMY_PLANS[plan.id];

  test(`${plan.id}: name, limits, storage, payment fee and extra-athlete price match the catalogue`, () => {
    assert.equal(plan.name, def.name);
    assert.equal(plan.includedAthletes, def.limits.athletes);
    assert.equal(plan.maxBranches, def.limits.branches);
    assert.equal(plan.staffLogins, def.limits.staffLogins);
    assert.equal(plan.storageGb, def.storageBytes === null ? null : def.storageBytes / 1024 ** 3);
    if (plan.paymentFeeBps !== null) assert.equal(plan.paymentFeeBps, def.payFeeBps);
    // D1–D29: AED 3 / 2 / 2 / 1.25 (SAR the same digits; USD 0.85 / 0.57 / 0.57 / 0.36).
    for (const currency of ["AED", "SAR", "USD"])
      assert.equal(plan.overage?.[currency], PLAN_CATALOGUE[plan.id].athleteOverage[currency]);
  });

  test(`${plan.id}: USD comes from the price book where the version in force authors it`, () => {
    const usd = book.books.high.USD?.[plan.id];
    if (usd === undefined) return;
    const shown = def.priceFrom ? plan.fromPrice : plan.monthly;
    assert.equal(shown?.USD, usd);
  });

  test(`${plan.id}: price-book amounts match price book version ${book.version}`, () => {
    for (const currency of ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"]) {
      const listed = book.books.high[currency]?.[plan.id];
      assert.ok(listed !== undefined, `${currency} ${plan.id} is in the price book`);
      const shown = def.priceFrom ? plan.fromPrice : plan.monthly;
      assert.equal(shown?.[currency], listed, `${currency} monthly`);
      if (!def.priceFrom) {
        const q = { book: "high", version: book.version, currency };
        assert.equal(
          plan.yearly?.[currency],
          quotedPeriodMinor(q, plan.id, "year") / 12,
          `${currency} yearly per month`,
        );
      }
    }
  });
}

// Owner decision 2026-10-18: the low book (EGP for Egypt, USD for the other low markets) is
// billing-only — the page shows the Gulf list — but the version in force must author every plan.
test(`price book version ${book.version} authors the low book in EGP and USD for every plan`, () => {
  for (const currency of ["EGP", "USD"]) {
    for (const id of ACADEMY_PLAN_IDS) {
      const listed = book.books.low[currency]?.[id];
      assert.ok(Number.isInteger(listed) && listed > 0, `low ${currency} ${id}`);
      assert.equal(listed % 100, 0, `low ${currency} ${id} is a whole unit`);
    }
  }
});

// Row 5.16: Gulf price points, authored from AED at the 2026-10-18 rates (AED per unit).
const AED_PER = {
  QAR: 3.6725 / 3.64,
  KWD: 3.6725 / 0.307,
  BHD: 3.6725 / 0.376,
  OMR: 3.6725 / 0.3845,
};
const EXP = { QAR: 2, KWD: 3, BHD: 3, OMR: 3 };

/** Every price table in the plans section, labelled. */
const tables = plans.flatMap((plan) =>
  [
    ["monthly", plan.monthly],
    ["yearly", plan.yearly],
    ["from", plan.fromPrice],
    ["overage", plan.overage],
  ]
    .filter(([, t]) => t)
    .map(([kind, table]) => ({ name: `${plan.id} ${kind}`, kind, table })),
);

for (const { name, kind, table } of tables) {
  test(`${name}: Gulf price points are within 5 % of AED and clean`, () => {
    for (const [currency, rate] of Object.entries(AED_PER)) {
      const local = table[currency];
      assert.ok(Number.isInteger(local) && local > 0, `${currency} is authored`);
      const aed = table.AED / 100;
      const asAed = (local / 10 ** EXP[currency]) * rate;
      // Yearly follows from monthly (next test); rounding down small dinar amounts can pass 5 %.
      if (kind !== "yearly") {
        assert.ok(Math.abs(asAed - aed) / aed <= 0.05, `${currency} ${local} ≈ AED ${aed}`);
      }
      // Stripe takes three-decimal amounts only in tens.
      if (EXP[currency] === 3) assert.equal(local % 10, 0, `${currency} ${local} ends in 0`);
      if (kind !== "overage") {
        assert.equal(local % 10 ** EXP[currency], 0, `${currency} ${local} is a whole unit`);
      }
    }
  });
}

test("Gulf yearly per month is ten months over twelve, rounded down to a whole unit", () => {
  for (const plan of plans.filter((p) => p.monthly && p.yearly)) {
    for (const currency of Object.keys(AED_PER)) {
      const unit = 10 ** EXP[currency];
      const expected = Math.floor(Math.floor((plan.monthly[currency] * 10) / 12) / unit) * unit;
      assert.equal(plan.yearly[currency], expected, `${plan.id} ${currency}`);
    }
  }
});

// Row 5.11 / owner decision 2026-11-12: AI ships as a beta with two allowances per plan, Sidekick
// credits and Video Analytics videos; the page and the pricing table agree with the figures
// `platform/ai` meters (`AI_TOKEN_CREDITS_PER_MONTH`, `VIDEO_ANALYSES_PER_MONTH`).
const { AI_TOKEN_CREDITS_PER_MONTH, VIDEO_ANALYSES_PER_MONTH } = await import(
  `${D}/academy-plans.ts`
);
const { AI_PLAN_CREDITS_ANSWER } = await import("../lib/marketing/content/docs/ai.ts");
const plus = (id) => (id === "enterprise" ? "+" : "");
const compareRow = (prefix) => {
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find((s) => s.planIds);
  const row = compare.groups.flatMap((g) => g.rows).find((r) => r.feature.startsWith(prefix));
  assert.ok(row, `the comparison has a "${prefix}" row`);
  return { row, planIds: compare.planIds };
};

test("the Sidekick credits row in the comparison matches the catalogue", () => {
  const { row, planIds } = compareRow("Sidekick AI credits");
  assert.deepEqual(
    row.values,
    planIds.map((id) => ({
      text: `${AI_TOKEN_CREDITS_PER_MONTH[id].toLocaleString("en-US")}${plus(id)}`,
    })),
  );
});

test("the Video Analytics row in the comparison shows footage hours from the catalogue (D5)", () => {
  const { row, planIds } = compareRow("Video Analytics");
  assert.deepEqual(
    row.values,
    planIds.map((id) => ({ text: `${VIDEO_ANALYSES_PER_MONTH[id] * 2}${plus(id)}` })),
  );
});

test("the AI page's plan answer names every plan's credits and videos", () => {
  for (const id of ACADEMY_PLAN_IDS) {
    const name = ACADEMY_PLANS[id].name;
    const credits = AI_TOKEN_CREDITS_PER_MONTH[id].toLocaleString("en-US");
    assert.ok(AI_PLAN_CREDITS_ANSWER.includes(`${name} ${credits}`), `${id}: ${credits}`);
    assert.ok(AI_PLAN_CREDITS_ANSWER.includes(`${name} ${VIDEO_ANALYSES_PER_MONTH[id] * 2}`), id);
  }
});

test("a Studio table without a Gulf amount shows USD, never a converted or zero price", async () => {
  const { priceIn } = await import("../components/marketing/pricing/pricing-math.ts");
  const table = { AED: 249_00, SAR: 249_00, USD: 68_00 };
  assert.deepEqual(priceIn(table, "BHD"), priceIn(table, "USD"));
  assert.equal(priceIn({ ...table, BHD: 25_000 }, "BHD").amountMinor, 25_000);
});
