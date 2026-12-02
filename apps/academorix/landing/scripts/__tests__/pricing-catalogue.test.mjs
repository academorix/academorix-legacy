/**
 * Guardrail (row 20.40): the pricing document (seeded to Sanity) agrees with the plan catalogue the
 * backend enforces — plan ids, limits, storage, payment fee and the AED / SAR / Gulf amounts of the price
 * book version in force (`PRICE_BOOK_VERSIONS`). USD is authored on the page (AED peg), not checked.
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const D = "../../../../../packages/academorix/domain/src";
const { ACADEMY_PLAN_IDS, ACADEMY_PLANS } = await import(`${D}/core/billing/academy-plans.ts`);
const { priceBookVersionAt, quotableVersionAt, quotedMonthlyMinor, quotedPeriodMinor } =
  await import(`${D}/core/billing/price-books.ts`);
const { ADD_ONS, PLAN_CATALOGUE } = await import(`${D}/core/billing/pricing-catalogue.ts`);
// The pricing documents of the 2026-11 redesign (/pricing and /pricing/add-ons): they replaced the
// earlier docs/pricing.ts, so the guardrail reads them.
const { PRICING_PAGES } =
  await import("../../src/constants/marketing/content/docs/land/pricing.constant.ts");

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
    // The extra-athlete price is the catalogue's own table (AED, SAR, USD), never typed.
    assert.deepEqual(plan.overage, { ...PLAN_CATALOGUE[plan.id].athleteOverage });
  });

  test(`${plan.id}: USD comes from the price book where the version in force authors it`, () => {
    const usd = book.books.high.USD?.[plan.id];
    if (usd === undefined) return;
    const shown = def.priceFrom ? plan.fromPrice : plan.monthly;
    assert.equal(shown?.USD, usd);
  });

  test(`${plan.id}: amounts match what checkouts quote in each currency (M1 gate included)`, () => {
    for (const currency of ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"]) {
      const version = quotableVersionAt(new Date(), "high", currency).version;
      const listed = quotedMonthlyMinor({ book: "high", version, currency }, plan.id);
      assert.ok(listed !== null, `${currency} ${plan.id} is in the price book`);
      const shown = def.priceFrom ? plan.fromPrice : plan.monthly;
      assert.equal(shown?.[currency], listed, `${currency} monthly`);
      if (!def.priceFrom) {
        const q = { book: "high", version, currency };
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

/**
 * Every price table in the plans section that is authored in the Gulf currencies, labelled (the
 * extra-athlete price comes from the catalogue in AED, SAR and USD only, checked above).
 */
const tables = plans.flatMap((plan) =>
  [
    ["monthly", plan.monthly],
    ["yearly", plan.yearly],
    ["from", plan.fromPrice],
  ]
    .filter(([, t]) => t)
    .map(([kind, table]) => ({ name: `${plan.id} ${kind}`, kind, table, plan: plan.id })),
);

for (const { name, kind, table, plan } of tables) {
  test(`${name}: Gulf price points are within 5 % of AED and clean`, () => {
    for (const [currency, rate] of Object.entries(AED_PER)) {
      const local = table[currency];
      assert.ok(Number.isInteger(local) && local > 0, `${currency} is authored`);
      // Against the AED price of the version this currency is quoted on (M1: an unconfirmed
      // currency still quotes version 3, so it is compared with version 3's AED).
      const version = quotableVersionAt(new Date(), "high", currency).version;
      const aedMinor =
        kind === "monthly" || kind === "from"
          ? quotedMonthlyMinor({ book: "high", version, currency: "AED" }, plan)
          : table.AED;
      const aed = aedMinor / 100;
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

// Row 5.11 / owner decision 2026-11-12: AI ships as a beta with two allowances per plan, AI
// credits and Video Analytics footage; the pricing comparison and the /ai page agree with the
// figures `platform/ai` meters (`AI_TOKEN_CREDITS_PER_MONTH`, `VIDEO_ANALYSES_PER_MONTH`).
const { AI_TOKEN_CREDITS_PER_MONTH, VIDEO_ANALYSES_PER_MONTH } = await import(
  `${D}/core/billing/academy-plans.ts`
);
const AI_DOCS = (await import("../../src/constants/marketing/content/docs/land/ai.constant.ts"))
  .DOCS;
const { AI_PLANS_ANSWER: AI_PLANS_ANSWER_TOKENS } =
  await import("../../src/constants/marketing/content/docs/land/ai.constant.ts");
// The documents carry plan-value tokens (`{{plan:pro.ai_credits}}`); the page prints them filled from
// the plan tables, so the guardrail checks what a visitor reads.
const { resolvePlanValues } =
  await import("../../src/constants/marketing/prices/plan-tokens.constant.ts");
const { codePlanValues } =
  await import("../../src/constants/marketing/prices/plan-values.constant.ts");
const shown = (value) => resolvePlanValues(value, { locale: "en", table: codePlanValues() });
const AI_PLANS_ANSWER = shown(AI_PLANS_ANSWER_TOKENS);
const compareRow = (feature) => {
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find((s) => s.planIds);
  const row = compare.groups.flatMap((g) => g.rows).find((r) => r.feature === feature);
  assert.ok(row, `the comparison has a "${feature}" row`);
  return { row, planIds: compare.planIds };
};

test("the AI credits row in the comparison matches the catalogue", () => {
  const { row, planIds } = compareRow("AI credits");
  assert.deepEqual(
    shown(row.values),
    planIds.map((id) => ({ text: AI_TOKEN_CREDITS_PER_MONTH[id].toLocaleString("en-US") })),
  );
});

test("the Video Analytics row in the comparison shows footage hours from the catalogue (D5)", () => {
  const { row, planIds } = compareRow("Video analysis, footage hours");
  // While the price book has video analysis Coming (ACA-754, CTO 2 Dec ACA-3144) no plan is said to
  // include footage hours: every cell reads "Not on sale yet". On sale, the catalogue's hours.
  assert.deepEqual(
    shown(row.values),
    ADD_ONS.video_analysis.launchState === "live"
      ? planIds.map((id) => ({ text: `${VIDEO_ANALYSES_PER_MONTH[id] * 2}` }))
      : planIds.map(() => ({ text: "Not on sale yet" })),
  );
});

test("the AI page's credits table and plan answer name every plan's credits", () => {
  const allowance = AI_DOCS.flatMap((d) => d.sections ?? []).find((s) => s._type === "aiAllowance");
  assert.ok(allowance, "the /ai page has its credits section");
  const creditsRow = allowance.rows.find((r) => r.label === "AI credits a month");
  assert.deepEqual(
    shown(creditsRow?.values),
    ACADEMY_PLAN_IDS.map((id) => AI_TOKEN_CREDITS_PER_MONTH[id].toLocaleString("en-US")),
  );
  for (const id of ACADEMY_PLAN_IDS) {
    const name = ACADEMY_PLANS[id].name;
    const credits = AI_TOKEN_CREDITS_PER_MONTH[id].toLocaleString("en-US");
    assert.ok(
      AI_PLANS_ANSWER.includes(`${name} ${credits}`) ||
        AI_PLANS_ANSWER.includes(`${name} has ${credits}`),
      `${id}: ${credits}`,
    );
  }
});

test("a table without the visitor's currency shows AED, never a converted or zero price (ACA-2366)", async () => {
  const { priceIn } = await import("../../src/components/land/sections/pricing/pricing-math.ts");
  const table = { AED: 249_00, SAR: 249_00, USD: 68_00 };
  assert.deepEqual(priceIn(table, "BHD"), { amountMinor: 249_00, currency: "AED" });
  assert.equal(priceIn({ ...table, BHD: 25_000 }, "BHD").amountMinor, 25_000);
  const { SAR: _sar, ...noSar } = table;
  assert.deepEqual(priceIn(noSar, "SAR"), { amountMinor: 249_00, currency: "AED" });
});

// ACA-2366 (CTO 26 Nov): a plan card's prices come from the authored price book, never from a
// number typed into the dataset; a currency the book does not author is left out (AED shows).
test("plan cards take their prices from the price book, whatever the dataset typed (ACA-2366)", async () => {
  const { planPrices, withBookPlanPrices } =
    await import("../../src/constants/marketing/prices/plans.constant.ts");
  const at = new Date();
  const prices = planPrices(null, at);
  const card = (id, typed) => ({
    _type: "pricingPlans",
    plans: [{ id, limits: "", monthly: typed, yearly: typed, overage: typed, features: [] }],
  });
  // A typed SAR that is not the book's, and a typed EUR the book never authors.
  const typed = { AED: 1, SAR: 2, USD: 3, EUR: 4 };
  const out = withBookPlanPrices(card("pro", typed), prices).plans[0];
  for (const currency of ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"]) {
    const version = quotableVersionAt(at, "high", currency).version;
    const q = { book: "high", version, currency };
    assert.equal(out.monthly[currency], quotedMonthlyMinor(q, "pro"), `${currency} monthly`);
    assert.equal(
      out.yearly[currency],
      quotedPeriodMinor(q, "pro", "year") / 12,
      `${currency} yearly`,
    );
  }
  assert.equal(out.monthly.EUR, undefined, "a currency the book does not author is dropped");
  assert.deepEqual(out.overage, { ...PLAN_CATALOGUE.pro.athleteOverage });
  // The seeded document already agrees with the book: it comes back as the same object.
  const doc = PRICING_PAGES.find((p) => p.sections.some((s) => s._type === "pricingPlans"));
  assert.equal(withBookPlanPrices(doc, prices), doc);
  // A card the book does not know stays as typed.
  const own = card("custom", typed);
  assert.equal(withBookPlanPrices(own, prices), own);
});

// ACA-2366: when the catalogue endpoint answers, its amounts (what a checkout charges) lie over the
// code book; a currency it leaves out keeps the book's amount.
test("the catalogue's plan amounts lie over the price book, the book fills the rest (ACA-2366)", async () => {
  const { planPrices, withBookPlanPrices } =
    await import("../../src/constants/marketing/prices/plans.constant.ts");
  const at = new Date();
  const codeBook = planPrices(null, at).pro;
  const amount = (amountMinor) => ({ amountMinor, formatted: "" });
  const catalogue = {
    plans: [
      {
        id: "pro",
        monthly: { AED: amount(511_00) },
        // 12 × AED 425: a per-month yearly price; SAR 12.01 does not split into whole months.
        yearly: { AED: amount(5100_00), SAR: amount(12_01) },
        athleteOverage: { AED: amount(9_00) },
      },
    ],
    addOns: [],
    usage: [],
    packs: [],
    foundingOffers: [],
  };
  const pro = planPrices(catalogue, at).pro;
  assert.equal(pro.monthly.AED, 511_00, "the catalogue's monthly amount");
  assert.equal(pro.yearly.AED, 425_00, "the catalogue's year, per month");
  assert.equal(pro.overage.AED, 9_00, "the catalogue's extra-athlete amount");
  assert.equal(
    pro.monthly.SAR,
    codeBook.monthly.SAR,
    "a currency the catalogue leaves out: the book",
  );
  assert.equal(
    pro.yearly.SAR,
    codeBook.yearly.SAR,
    "a year that does not split into months: the book",
  );
  const card = {
    id: "pro",
    limits: "",
    monthly: { ...codeBook.monthly },
    yearly: { ...codeBook.yearly },
    overage: { ...codeBook.overage },
  };
  const out = withBookPlanPrices({ plans: [card] }, planPrices(catalogue, at)).plans[0];
  assert.equal(out.monthly.AED, 511_00);
  assert.equal(out.yearly.AED, 425_00);
  assert.equal(out.overage.AED, 9_00);
});

// Owner decisions of 15 Nov: add-on prices are read from the price book (never typed into a
// document), the own domain is the same priced add-on on every plan, and no price says "before VAT".
test("add-on cards carry no typed price: the components read the price book", () => {
  const lists = PRICING_PAGES.flatMap((p) => p.sections).filter((s) => s._type === "pricingAddOns");
  assert.ok(lists.length > 0 && lists.every((l) => l.items.length > 0), "the pages list add-ons");
  for (const item of lists.flatMap((l) => l.items)) assert.equal(item.price, null, item.id);
});

test("the comparison prices the own domain the same on every plan and states no old claim", () => {
  const { row, planIds } = compareRow("Your own domain");
  assert.equal(row.values.length, planIds.length);
  for (const v of row.values) assert.deepEqual(v, row.values[0], "one price on every plan");
  assert.equal(typeof row.values[0], "object", "a price, never a tick");
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find((s) => s.planIds);
  const texts = compare.groups
    .flatMap((g) => g.rows)
    .flatMap((r) => r.values)
    .filter((v) => typeof v === "object")
    .map((v) => v.text);
  assert.ok(!texts.includes("Add-on"), "every add-on cell names its price or what it needs");
  const all = JSON.stringify(PRICING_PAGES);
  for (const claim of ["capped at the higher plan", "5 % over", "before VAT", "zero retention"])
    assert.ok(!all.includes(claim), `no "${claim}" claim`);
});
