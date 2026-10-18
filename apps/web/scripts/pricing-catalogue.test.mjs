/**
 * Guardrail (row 20.40): the pricing document (seeded to Sanity) agrees with the plan catalogue the
 * backend enforces — plan ids, limits, storage, payment fee and the AED / SAR amounts of the price
 * book version in force (`PRICE_BOOK_VERSIONS`). USD is authored on the page (AED peg), not checked.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const D = "../../../packages/academorix/domain/src";
const { ACADEMY_PLAN_IDS, ACADEMY_PLANS } = await import(`${D}/academy-plans.ts`);
const { priceBookVersionAt, quotedPeriodMinor } = await import(`${D}/price-books.ts`);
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

  test(`${plan.id}: name, limits, storage and payment fee match the catalogue`, () => {
    assert.equal(plan.name, def.name);
    assert.equal(plan.includedAthletes, def.limits.athletes);
    assert.equal(plan.maxBranches, def.limits.branches);
    assert.equal(plan.staffLogins, def.limits.staffLogins);
    assert.equal(plan.storageGb, def.storageBytes === null ? null : def.storageBytes / 1024 ** 3);
    if (plan.paymentFeeBps !== null) assert.equal(plan.paymentFeeBps, def.payFeeBps);
  });

  test(`${plan.id}: AED and SAR amounts match price book version ${book.version}`, () => {
    for (const currency of ["AED", "SAR"]) {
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

// Row 5.11: AI ships as a beta with credits per plan; the page and the pricing table agree with
// the credits `platform/ai` meters (`aiCreditsPerMonth`).
const { AI_PLAN_CREDITS_ANSWER } = await import("../lib/marketing/content/docs/ai.ts");
const shownCredits = (id) => {
  const n = ACADEMY_PLANS[id].aiCreditsPerMonth;
  return n === null ? null : n.toLocaleString("en-US");
};

test("the AI credits row in the comparison matches the catalogue", () => {
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find((s) => s.planIds);
  const row = compare.groups.flatMap((g) => g.rows).find((r) => r.feature.startsWith("AI credits"));
  assert.ok(row, "the comparison has an AI credits row");
  assert.deepEqual(
    row.values,
    compare.planIds.map((id) => ({ text: shownCredits(id) ?? "Unlimited" })),
  );
});

test("the AI page's plan answer names every plan's credits", () => {
  for (const id of ACADEMY_PLAN_IDS) {
    const credits = shownCredits(id) ?? "unlimited";
    assert.ok(
      AI_PLAN_CREDITS_ANSWER.includes(`${ACADEMY_PLANS[id].name} ${credits}`),
      `${id}: ${credits}`,
    );
  }
});
