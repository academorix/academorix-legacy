/**
 * Guardrail (CTO 2 Dec, ACA-3144, option a; owner landing claims 29 Nov: a Coming feature is never
 * sold as included, and ONE status source drives both the copy and the badge): every add-on whose
 * launch state in the price book is not `live` reads Coming on the landing, with no price and no
 * demo. The set is read from the price book (`ADD_ONS[id].launchState`), never typed here, so the
 * day an add-on is put on sale (or taken off sale) this check follows it.
 *
 * For each such add-on it checks, on the resolved documents (prices filled as a visitor sees them):
 *   - its page `/pricing/add-ons/<slug>`: the hero chip is Coming with the "Tell me when it is ready"
 *     dialog and no action, the capsule leads with "Not on sale yet", no price table (unless it is
 *     Coming only because production is not configured, ACA-2971), and nowhere a price, an amount,
 *     "Book a demo", a link to the demo or the trial, or an answer that says it is Live;
 *   - its card on /pricing/add-ons: the Coming chip and "Not on sale yet" as its price;
 *   - its rows in the plan comparison: the Coming chip, and no plan that sells or includes it;
 *   - every related card that leads to its page: Coming, with no price.
 * `comingFaults` is proven to fail on fixtures that show a price or a demo for a `soon` add-on.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const C = "../../src/constants/marketing/content";
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const { ADDON_OF, ADDON_SLUGS, NOT_CONFIGURED_SLUGS, NOT_ON_SALE } = await import(
  `${C}/docs/land/addons-prices.constant.ts`
);
const { DOCS } = await import(`${C}/docs/land/addons.constant.ts`);
const { PRICING_PAGES } = await import(`${C}/docs/land/pricing.constant.ts`);
const { codePriceTable } = await import("../../src/constants/marketing/prices/book.constant.ts");
const { resolvePrices } = await import("../../src/constants/marketing/prices/resolve.constant.ts");
const { DEMO_HREF, START_TRIAL_HREF } =
  await import("../../src/functions/marketing/site.function.ts");

const TABLE = codePriceTable(new Date());
const resolved = (v) => resolvePrices(v, { currency: "AED", table: TABLE });

/** A currency amount ("AED 120.00", "SAR 56") or a bare two-decimal amount ("169.00"). */
const AMOUNT = /\b(AED|SAR|USD|QAR|KWD|BHD|OMR|EUR|GBP)[\s ]*[-−]?[\d٠-٩]/;
const BARE = /(?<![\d.,:{])\d{1,3}(?:,\d{3})*\.\d{2}(?![\d%])/;

/** The add-on pages whose price-book entry is not on sale, read from the price book. */
const COMING_SLUGS = ADDON_SLUGS.filter((s) => {
  const id = ADDON_OF[s];
  return id !== null && ADD_ONS[id].launchState !== "live";
});

/**
 * What is wrong with an add-on page of an add-on that is not on sale (`doc` resolved, `slug` its
 * page, `opts.keepsTable` when production configuration alone makes it Coming).
 */
export function comingFaults(doc, slug, opts = {}) {
  const out = [];
  const id = ADDON_OF[slug] ?? slug;
  const hero = doc.sections.find((s) => s.slug === slug && s.capsule);
  if (!hero) out.push(`${slug}: no hero`);
  else {
    if (hero.status !== "coming") out.push(`${slug}: hero status "${hero.status}"`);
    if (hero.action !== undefined) out.push(`${slug}: hero action ${JSON.stringify(hero.action)}`);
    if (!hero.notify) out.push(`${slug}: no "Tell me when it is ready" dialog`);
    if (!opts.keepsTable && hero.capsule.lead !== NOT_ON_SALE)
      out.push(`${slug}: capsule leads with "${hero.capsule.lead}"`);
  }
  if (!opts.keepsTable && doc.sections.some((s) => s._type === "addOnPricing"))
    out.push(`${slug}: a price table`);
  const walk = (v, at) => {
    if (typeof v === "string") {
      if (!opts.keepsTable && (AMOUNT.test(v) || BARE.test(v) || /\{\{(price|amount):/.test(v)))
        out.push(`${at}: a price: ${v.slice(0, 80)}`);
      if (/\bBook a demo\b/i.test(v)) out.push(`${at}: Book a demo`);
      if (/\bis Live\b/.test(v)) out.push(`${at}: says it is Live`);
      if (v === DEMO_HREF || v === START_TRIAL_HREF) out.push(`${at}: a link to ${v}`);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`));
    if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        // A related card of ANOTHER add-on keeps its own words; it is checked on its own page.
        if (k === "items" && v._type === "addOnRelated") {
          x.forEach((c, i) => {
            if (c.slug === slug) walk(c, `${at}.items[${i}]`);
          });
          continue;
        }
        walk(x, `${at}.${k}`);
      }
  };
  walk(doc, `${slug}(${id})`);
  return out;
}

test("the price book has add-ons off sale with pages: video analysis and the Ads connector (ACA-3144, ACA-3030)", () => {
  for (const slug of ["video-analysis", "ads-connector"])
    assert.ok(COMING_SLUGS.includes(slug), `${slug} is Coming in the price book`);
  // Shop, Showcase studio and Workforce are on sale (ACA-3030, owner decision 2 Dec, FIG-88).
  for (const slug of ["shop", "showcase-studio", "workforce"])
    assert.ok(!COMING_SLUGS.includes(slug), `${slug} is on sale in the price book`);
  // Every add-on of the price book that is off sale and has a page is found through ADDON_OF.
  for (const [id, d] of Object.entries(ADD_ONS))
    if (d.launchState === "soon" && Object.values(ADDON_OF).includes(id))
      assert.ok(
        COMING_SLUGS.some((s) => ADDON_OF[s] === id),
        id,
      );
});

test("every add-on page whose price-book status is not live renders Coming, with no price and no demo", () => {
  const faults = [];
  for (const slug of COMING_SLUGS) {
    const doc = DOCS.find((d) => d.slug === `add-on-${slug}`);
    assert.ok(doc, slug);
    faults.push(...comingFaults(resolved(doc), slug));
  }
  assert.deepEqual(faults, []);
});

test("every related card that leads to a Coming add-on is Coming, with no price", () => {
  const faults = [];
  for (const doc of DOCS)
    for (const s of doc.sections.filter((x) => x._type === "addOnRelated"))
      for (const c of resolved(s).items.filter((x) => COMING_SLUGS.includes(x.slug))) {
        if (c.status !== "coming") faults.push(`${doc.slug} → ${c.slug}: "${c.status}"`);
        if (c.price !== NOT_ON_SALE) faults.push(`${doc.slug} → ${c.slug}: price "${c.price}"`);
      }
  assert.deepEqual(faults, []);
});

test("the pricing cards and the plan comparison show every Coming add-on Coming, unpriced and not included", () => {
  const page = resolved(PRICING_PAGES.find((p) => p.slug === "pricing-add-ons"));
  const cards = page.sections.find((s) => s._type === "pricingAddOns").land.items;
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find(
    (s) => s._type === "pricingComparison",
  );
  const rows = compare.groups.flatMap((g) => g.rows);
  for (const slug of COMING_SLUGS) {
    if (NOT_CONFIGURED_SLUGS.includes(slug)) continue;
    const id = ADDON_OF[slug];
    const card = cards.find((c) => c.id === id || c.slug === slug);
    assert.ok(card, `${slug}: a card`);
    assert.equal(card.status, "coming", `${slug}: card chip`);
    assert.equal(card.price, undefined, `${slug}: card price`);
    assert.equal(card.facts.find((f) => f.label === "Price").value, NOT_ON_SALE, slug);
    const row = rows.find((r) => r.feature === card.name || r.feature === ADD_ONS[id].name);
    if (!row) continue;
    assert.ok(
      compare.priceGroup.statuses.some((x) => x.feature === row.feature && x.status === "coming"),
      `${row.feature}: the Coming chip`,
    );
    for (const v of row.values)
      assert.deepEqual(v, { text: NOT_ON_SALE }, `${row.feature}: ${JSON.stringify(v)}`);
  }
  // The plans' footage hours are video analysis's: Coming, and no plan is said to include them.
  const hours = rows.find((r) => r.feature === "Video analysis, footage hours");
  if (ADD_ONS.video_analysis.launchState !== "live") {
    assert.ok(compare.priceGroup.statuses.some((x) => x.feature === hours.feature));
    for (const v of hours.values) assert.deepEqual(v, { text: NOT_ON_SALE });
  }
});

test("PROOF: the check fails on a 'soon' add-on page that shows a price, a demo or a Live chip", () => {
  const soon = COMING_SLUGS.find((s) => s === "video-analysis");
  const doc = structuredClone(DOCS.find((d) => d.slug === `add-on-${soon}`));
  assert.deepEqual(comingFaults(resolved(doc), soon), [], "the real page is clean");
  const hero = doc.sections.find((s) => s.slug === soon && s.capsule);
  // 1. A price on the capsule (as the page had before ACA-3144) and in a product tile.
  hero.capsule = { lead: "AED 120.00", lines: ["a month on Starter"] };
  hero.products = [{ name: "Training top", price: "AED 120.00" }];
  // 2. The Live chip and the demo, and a priced table.
  hero.status = "shipped";
  hero.action = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
  doc.sections.push({
    _type: "addOnPricing",
    table: { rows: [{ cells: [{ text: "{{price:addon.white_label.pro}}" }] }] },
  });
  doc.sections.push({
    _type: "addOnQuestions",
    items: [{ q: "Now?", a: "Video analysis is Live." }],
  });
  const faults = comingFaults(resolved(doc), soon);
  for (const want of [
    'hero status "shipped"',
    "hero action",
    'capsule leads with "AED 120.00"',
    "a price table",
    "a price: AED 120.00",
    "Book a demo",
    `a link to ${DEMO_HREF}`,
    "says it is Live",
  ])
    assert.ok(
      faults.some((f) => f.includes(want)),
      `missed "${want}" in:\n  ${faults.join("\n  ")}`,
    );
});

test("PROOF: a fixture price book with a 'soon' add-on shown priced fails; the same add-on live passes", () => {
  const page = (status, lead) => ({
    _type: "page",
    slug: "add-on-probe",
    sections: [
      { slug: "probe", status, capsule: { lead, lines: [] }, notify: {} },
      { _type: "faq", items: [{ a: `Probe is ${lead}.` }] },
    ],
  });
  const soonPriced = comingFaults(page("coming", "AED 99.00"), "probe");
  assert.ok(
    soonPriced.some((f) => f.includes("a price: AED 99.00")),
    soonPriced.join("\n"),
  );
  assert.ok(soonPriced.some((f) => f.includes('capsule leads with "AED 99.00"')));
  assert.deepEqual(comingFaults(page("coming", NOT_ON_SALE), "probe"), []);
});
