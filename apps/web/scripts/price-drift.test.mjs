/**
 * Price drift alarm (landing round 6, CTO ruling B5, ACA-2527): the copy keeps its price tokens
 * (`{{price:plan.pro.month}}`, `lib/marketing/prices/tokens.ts`), and this test resolves them the way
 * the pages do (`resolvePrices`, with the domain catalogue's price table `codePriceTable`) and
 * compares what they print with the prices the page draws from the plan catalogue itself: the plan
 * cards of /pricing (`pricingPlans`, priced by `billed` / `priceIn` and the one money formatter) and
 * the add-ons matrix head (owner round 3, screenshot 382). Any drift fails, and so does a token the
 * catalogue does not know.
 *
 *   1. Every price token in the documents, the navigation, the site settings and all fourteen
 *      dictionaries names a key the catalogue carries (no unknown or malformed token).
 *   2. A plan's monthly price token prints, in every currency the plan cards offer, exactly the price
 *      that plan's card shows; its extra-athlete token prints the card's extra-athlete price in every
 *      currency the card authors one in.
 *   3. The add-ons matrix head (382) shows each plan's card price under its name ("From" before
 *      Enterprise's).
 *   4. Every string of the copy that carries a plan token reads the same priced from the catalogue as
 *      priced from what the cards show, in every currency: one sentence never quotes another price.
 *
 * Each check has a must-fail fixture (a doctored catalogue, a doctored card, an unknown token).
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const C = "../lib/marketing/content";
const P = "../lib/marketing/prices";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { PRICING_PAGES } = await import(`${C}/docs/land/pricing.ts`);
const { DOCS: GROW_DOCS } = await import(`${C}/docs/land/tours-grow.ts`);
const { codePriceTable } = await import(`${P}/book.ts`);
const { resolvePrices, resolveText } = await import(`${P}/resolve.ts`);
const { PRICE_KEY, tokensIn } = await import(`${P}/tokens.ts`);
const { formatPrice } = await import(`${P}/money.ts`);
const { billed, priceIn } = await import("../components/land/sections/pricing/pricing-math.ts");
const { matrixHead } = await import("../components/land/sections/tours-grow/price-matrix.ts");
const { ACADEMY_PLAN_IDS, ACADEMY_PLANS } = await import("../lib/marketing/plan-facts.ts");

/** The domain catalogue as the pages price it (the code price book; the overlay only replaces keys). */
const TABLE = codePriceTable(new Date());

const PLANS_SECTION = PRICING_PAGES.flatMap((p) => p.sections).find(
  (s) => s._type === "pricingPlans",
);
const PLANS = PLANS_SECTION?.plans ?? [];
/** Every currency the plan cards can be shown in (the visitor's region picks one). */
const CURRENCIES = [...new Set((PLANS_SECTION?.regions ?? []).map((r) => r.currency))];

/** The price a plan card shows in `currency` (monthly billing; a "from" plan its from price), or null. */
function cardPrice(plan, currency) {
  const m =
    billed(plan, "monthly", currency)?.perMonth ??
    (plan.fromPrice ? priceIn(plan.fromPrice, currency) : null);
  return m ? formatPrice(m) : null;
}

/** What the cards show, as a price table: the plan keys only, in the currencies the cards print. */
function shownTable(plans) {
  const table = {};
  for (const plan of plans) {
    const month = {};
    for (const currency of CURRENCIES) {
      const m =
        billed(plan, "monthly", currency)?.perMonth ??
        (plan.fromPrice ? priceIn(plan.fromPrice, currency) : null);
      if (m?.currency === currency) month[currency] = m.amountMinor;
    }
    table[`plan.${plan.id}.month`] = month;
    if (plan.overage) table[`plan.${plan.id}.overage`] = { ...plan.overage };
  }
  return table;
}

/** Where a plan's tokens and its card disagree, in any currency. */
function planDrift(table, plans) {
  const drift = [];
  for (const plan of plans) {
    for (const currency of CURRENCIES) {
      const missing = [];
      const token = resolveText(`{{price:plan.${plan.id}.month}}`, {
        currency,
        table,
        onMissing: (k) => missing.push(k),
      });
      const card = cardPrice(plan, currency);
      if (missing.length || token !== card)
        drift.push(`${currency} ${plan.id} month: card ${card}, token ${token || "nothing"}`);
    }
    for (const currency of Object.keys(plan.overage ?? {})) {
      const token = resolveText(`{{price:plan.${plan.id}.overage}}`, { currency, table });
      const card = formatPrice(priceIn(plan.overage, currency));
      if (token !== card)
        drift.push(`${currency} ${plan.id} overage: card ${card}, token ${token || "nothing"}`);
    }
  }
  return drift;
}

/** Every price token written in `texts` that the catalogue `table` does not carry (or that is malformed). */
function unknownTokens(texts, table) {
  const unknown = new Set();
  for (const text of texts)
    for (const raw of text.match(/\{\{(?:price|amount):[^}]*\}\}/g) ?? []) {
      const [token] = tokensIn(raw);
      if (!token || !PRICE_KEY.test(token.key) || !table[token.key]) unknown.add(raw);
    }
  return [...unknown].sort();
}

/** Every string of a value with its path. */
function strings(value, path, into = []) {
  if (typeof value === "string") into.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, into));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) strings(v, path ? `${path}.${k}` : k, into);
  return into;
}

/** The copy: [name, value] for every document, the navigation, the settings and each dictionary. */
const DICTIONARIES = [
  ["ar", AR.strings],
  ["ru", RU.strings],
  ...readdirSync(join(WEB, "public/i18n"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => [f, JSON.parse(readFileSync(join(WEB, "public/i18n", f), "utf8")).strings]),
];
const COPY = [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .map((doc) => [`${doc._type}:${doc.slug}`, doc]),
  ["navigation", LOCAL_NAVIGATION],
  ["settings", LOCAL_SITE_SETTINGS],
  // a dictionary's keys are the English sentences; its values are what the page prints
  ...DICTIONARIES.map(([name, dict]) => [name, Object.values(dict)]),
];
const COPY_TEXTS = [
  ...COPY.flatMap(([name, value]) => strings(value, name).map(([, text]) => text)),
  ...DICTIONARIES.flatMap(([, dict]) => Object.keys(dict)),
];

/** The strings of the copy that read differently priced from `table` than from what `plans` show. */
function copyDrift(copy, table, plans) {
  const shown = { ...table, ...shownTable(plans) };
  const drift = [];
  for (const currency of CURRENCIES)
    for (const [name, value] of copy) {
      const missing = [];
      const priced = strings(
        resolvePrices(value, { currency, table, onMissing: (k) => missing.push(k) }),
        name,
      );
      const asShown = strings(resolvePrices(value, { currency, table: shown }), name);
      priced.forEach(([path, text], i) => {
        if (text !== asShown[i][1]) drift.push(`${currency} ${path}: ${text} / ${asShown[i][1]}`);
      });
      for (const key of new Set(missing)) drift.push(`${currency} ${name}: no price for ${key}`);
    }
  return drift;
}

describe("price drift: the tokens print the prices the page shows", () => {
  it("reads the plan cards and the copy (the alarm cannot pass on nothing)", () => {
    assert.deepEqual(
      PLANS.map((p) => p.id),
      [...ACADEMY_PLAN_IDS],
    );
    assert.ok(CURRENCIES.length >= 7, `the cards offer ${CURRENCIES.join(", ")}`);
    assert.ok(DICTIONARIES.length >= 14, `${DICTIONARIES.length} dictionaries`);
    const planTokens = COPY_TEXTS.filter((t) => /\{\{(?:price|amount):plan\./.test(t));
    assert.ok(planTokens.length > 20, `${planTokens.length} strings carry a plan token`);
  });

  it("1 · every token in the copy names a price the catalogue carries", () => {
    assert.deepEqual(unknownTokens(COPY_TEXTS, TABLE), [], "unknown or malformed price tokens");
  });

  it("1 · finds an unknown or malformed token (must-fail fixture)", () => {
    assert.deepEqual(
      unknownTokens(
        [
          "From {{price:plan.gold.month}} a month",
          "{{price:addon.own_domain.starter}} a month on Starter",
          "{{amount:Plan.Pro}} on Pro",
        ],
        TABLE,
      ),
      ["{{amount:Plan.Pro}}", "{{price:plan.gold.month}}"],
    );
  });

  it("2 · a plan's tokens print its card's price, in every currency the cards offer", () => {
    assert.deepEqual(planDrift(TABLE, PLANS), [], "a plan token drifts from its card");
  });

  it("2 · finds a drift either way: catalogue moved, or card moved (must-fail fixture)", () => {
    const pro = TABLE["plan.pro.month"];
    const moved = { ...TABLE, "plan.pro.month": { ...pro, AED: pro.AED + 10000 } };
    assert.deepEqual(
      planDrift(moved, PLANS).map((d) => d.split(":")[0]),
      ["AED pro month"],
    );
    const cards = PLANS.map((p) =>
      p.id === "starter" ? { ...p, monthly: { ...p.monthly, USD: p.monthly.USD + 100 } } : p,
    );
    assert.deepEqual(
      planDrift(TABLE, cards).map((d) => d.split(":")[0]),
      ["USD starter month"],
    );
  });

  it("3 · the add-ons matrix head (382) shows each plan's card price, in every currency", () => {
    const section = GROW_DOCS.flatMap((d) => d.sections ?? []).find(
      (s) => s._type === "growPrices",
    );
    const head = matrixHead(section);
    assert.deepEqual(
      head.plans.map((p) => p.name),
      PLANS.map((p) => p.name),
    );
    for (const currency of CURRENCIES)
      head.plans.forEach((column, i) => {
        const plan = PLANS[i];
        const shown = resolvePrices(column.price, { currency, table: TABLE });
        const from = ACADEMY_PLANS[plan.id].priceFrom ? "From " : "";
        assert.equal(shown?.text, `${from}${cardPrice(plan, currency)}`, `${currency} ${plan.id}`);
      });
  });

  it("4 · every sentence with a plan token reads the cards' price, in every currency", () => {
    assert.deepEqual(copyDrift(COPY, TABLE, PLANS), [], "a sentence quotes another price");
  });

  it("4 · finds a sentence that quotes another price (must-fail fixture)", () => {
    const copy = [["fixture", ["{{price:plan.business.month}} a month · no VAT", "No price"]]];
    assert.deepEqual(copyDrift(copy, TABLE, PLANS), []);
    const business = TABLE["plan.business.month"];
    const moved = { ...TABLE, "plan.business.month": { ...business, SAR: business.SAR + 1 } };
    assert.deepEqual(
      copyDrift(copy, moved, PLANS).map((d) => d.split(":")[0]),
      ["SAR fixture[0]"],
    );
    const unknown = [["fixture", ["From {{price:plan.gold.month}}"]]];
    assert.ok(
      copyDrift(unknown, TABLE, PLANS).some((d) => /no price for plan\.gold\.month/.test(d)),
    );
  });
});
