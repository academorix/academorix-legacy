/**
 * Add-on status on the site (owner, 2026-11-16: every add-on is day one, so all sixteen said Live; CTO,
 * 28 Nov: the Ads connector is off sale until it connects something, so the price book says "soon" for it
 * and its page says Coming). Order of authority: the price book's Coming first, then the Ops status record
 * (chip `/pricing/add-ons/<slug>`), the owner's Live list, the price book, the content file. Run:
 * `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const P = "../lib/marketing/content/docs/land";
const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const {
  ADDON_OF,
  ADDON_SLUGS,
  OWNER_LIVE_SLUGS,
  PRICE_BOOK_ID,
  SLUG_OF_PRICE_BOOK_ID,
  addOnChipKey,
  statusOf,
  statusSource,
} = await import(`${P}/addons-prices.ts`);
const { DOCS } = await import(`${P}/addons.ts`);
const { PRICING_PAGES } = await import(`${P}/pricing.ts`);
const { applyAddOnStatuses } = await import("../lib/marketing/content/addon-status-overlay.ts");

/** Off sale (CTO 28 Nov): the price book marks it Coming. */
const COMING = ["ads-connector"];
const ALL_LIVE = ADDON_SLUGS.filter((s) => !COMING.includes(s));
const heroOf = (slug) =>
  DOCS.find((d) => d.slug === `add-on-${slug}`).sections.find((s) => s.slug === slug && s.capsule);

test("every add-on on sale reads Live without any record; the sixteen are those and the Coming ones", () => {
  assert.equal(ADDON_SLUGS.length, 16);
  assert.equal(ALL_LIVE.length + COMING.length, 16);
  assert.deepEqual([...OWNER_LIVE_SLUGS].sort(), [...ALL_LIVE].sort());
  for (const slug of ALL_LIVE) {
    assert.equal(statusOf(slug, "coming"), "shipped", slug);
    assert.equal(statusSource(slug), "site-record", slug);
    const hero = heroOf(slug);
    assert.equal(hero.status, "shipped", slug);
    assert.equal(hero.notify, undefined, slug);
    assert.equal(hero.comingNote, undefined, slug);
    assert.ok(hero.action, `${slug} has its one lime action`);
    assert.equal(hero.action.label, "Book a demo", slug);
  }
});

test("no add-on page on sale asks a visitor to wait: no Coming, no 'Tell me when it is ready'", () => {
  const text = JSON.stringify(DOCS.filter((d) => !COMING.some((s) => d.slug === `add-on-${s}`)));
  for (const word of [
    "Tell me when it is ready",
    "have no date",
    "is Coming",
    "Not yet. It is planned",
  ])
    assert.ok(!text.includes(word), word);
});

test("Workforce is the old Operations: the page slug changed, the price book id stays operations", () => {
  assert.ok(ADDON_SLUGS.includes("workforce"));
  assert.ok(!ADDON_SLUGS.includes("operations"));
  assert.equal(PRICE_BOOK_ID.workforce, "operations");
  assert.equal(SLUG_OF_PRICE_BOOK_ID.operations, "workforce");
  assert.ok(DOCS.find((d) => d.slug === "add-on-workforce"));
  // The page holds no inventory: stock and equipment are in Inventory, said once.
  const page = JSON.stringify(DOCS.find((d) => d.slug === "add-on-workforce"));
  assert.ok(!/inventory is|kit room|Count the kit|min 8|reorder/i.test(page));
  assert.equal((page.match(/Stock and equipment are in Inventory/g) ?? []).length, 1);
});

test("the price book never contradicts the site: it says soon, live or has no entry, never a hidden state", () => {
  // Own domain and payroll are in the price book (today "soon": the build lane flips them to "live");
  // Shop, Showcase, video analysis and Workforce are not in it yet. Either way the site says Live,
  // and once the price book says live the two agree without this list.
  assert.equal(ADDON_OF["own-domain"], "own_domain");
  assert.equal(ADDON_OF["payroll-wps"], "payroll");
  assert.equal(ADDON_OF.shop, null);
  assert.equal(ADDON_OF.workforce, null);
  for (const id of ["own_domain", "payroll"])
    assert.ok(["soon", "live"].includes(ADD_ONS[id].launchState), id);
});

test("the Ops record wins in both directions", () => {
  assert.equal(statusOf("shop", "coming", "coming"), "coming");
  assert.equal(statusOf("white-label", "coming", "live"), "shipped");
  assert.equal(statusOf("shop", "coming", "beta_invite"), "beta");
  assert.equal(statusOf("shop", "coming", null), "shipped");
});

test("the overlay changes only add-on chips, only on /pricing documents, and only where they differ", () => {
  const addOn = DOCS.find((d) => d.slug === "add-on-white-label");
  assert.equal(heroOf("white-label").status, "shipped");
  // Ops can still take an add-on back to Coming at run time.
  const chips = new Map([[addOnChipKey("white-label"), "coming"]]);
  const flipped = applyAddOnStatuses(addOn, chips);
  const hero = flipped.sections.find((s) => s.slug === "white-label" && s.capsule);
  assert.equal(hero.status, "coming");
  // The source document is never mutated.
  assert.equal(heroOf("white-label").status, "shipped");
  // No answer, no chip, or the same state: the same object.
  assert.equal(applyAddOnStatuses(addOn, null), addOn);
  assert.equal(applyAddOnStatuses(addOn, new Map()), addOn);
  assert.equal(applyAddOnStatuses(addOn, new Map([[addOnChipKey("shop"), "coming"]])), addOn);
  const same = DOCS.find((d) => d.slug === "add-on-shop");
  assert.equal(applyAddOnStatuses(same, new Map([[addOnChipKey("shop"), "live"]])), same);
  // A document outside /pricing is left alone.
  const other = { path: "/safety", sections: [{ slug: "shop", status: "shipped", capsule: {} }] };
  assert.equal(applyAddOnStatuses(other, chips), other);
});

test("the related cards and the pricing cards are Live, and follow the record too", () => {
  const related = DOCS.flatMap((d) => d.sections).find(
    (s) => s._type === "addOnRelated" && s.items.some((i) => i.slug === "shop"),
  );
  assert.equal(related.items.find((i) => i.slug === "shop").status, "shipped");
  const doc = { path: "/pricing/add-ons/x", sections: [related] };
  const out = applyAddOnStatuses(doc, new Map([[addOnChipKey("shop"), "coming"]]));
  assert.equal(out.sections[0].items.find((i) => i.slug === "shop").status, "coming");

  const page = PRICING_PAGES.find((p) => p.slug === "pricing-add-ons");
  const cards = page.sections.find((s) => s._type === "pricingAddOns");
  const card = (id) => cards.land.items.find((c) => c.id === id);
  const cardsIn = (d) => d.sections.find((s) => s._type === "pricingAddOns").land.items;
  // Every card on sale is Live (no chip on a card means Live); the Ads connector's says Coming.
  for (const c of cards.land.items)
    assert.equal(c.status, c.id === "ads_connector" ? "coming" : undefined, c.id);
  // Shop and Workforce: no invented price. The card id is the price book's (`operations`).
  for (const id of ["shop", "operations"])
    assert.equal(card(id).facts.find((f) => f.label === "Price").value, "Price shown at checkout");
  const back = applyAddOnStatuses(page, new Map([[addOnChipKey("workforce"), "coming"]]));
  assert.equal(cardsIn(back).find((c) => c.id === "operations").status, "coming");
  const showcase = applyAddOnStatuses(page, new Map([[addOnChipKey("showcase-studio"), "coming"]]));
  assert.equal(cardsIn(showcase).find((c) => c.id === "showcase").status, "coming");
});

test("the Ads connector is off sale (CTO 28 Nov): Coming everywhere, with no price and nothing to buy", () => {
  assert.equal(ADD_ONS.ads_connector.launchState, "soon");
  assert.ok(!OWNER_LIVE_SLUGS.includes("ads-connector"));
  // The price book's Coming wins over the Ops record, whatever it says.
  for (const record of [null, "live", "beta_invite", "coming"])
    assert.equal(statusOf("ads-connector", "live", record), "coming", String(record));
  assert.equal(statusSource("ads-connector"), "price-book");

  const doc = DOCS.find((d) => d.slug === "add-on-ads-connector");
  const hero = heroOf("ads-connector");
  assert.equal(hero.status, "coming");
  assert.equal(hero.action, undefined, "no Book a demo in the hero: the notify dialog instead");
  assert.equal(hero.notify.button, "Tell me when it is ready");
  assert.equal(hero.notify.list, "addon-ads-connector");
  assert.ok(hero.comingNote);
  assert.deepEqual(hero.capsule, { lead: "Not on sale yet", lines: ["Needs Pro or higher"] });
  // No amount of it anywhere on its page, and nothing that says it is Live or can be set up today.
  const text = JSON.stringify(doc);
  assert.ok(!/\{\{(price|amount):addon\.ads_connector/.test(text), "no price token");
  assert.ok(!/is Live/.test(text), "no 'is Live' answer");
  assert.ok(!text.includes("show you the set-up on a practice academy"), "no set-up promise");
  const table = doc.sections.find((s) => s._type === "addOnPricing").table;
  for (const c of table.rows[0].cells) assert.deepEqual(c, { text: "Not on sale yet", kind: "no" });
  const need = doc.sections.find((s) => s._type === "addOnNeeds");
  assert.equal(
    need.plan.text,
    "Not on sale yet. Needs Pro or higher. Nothing is charged before it opens.",
  );
  // A Live chip from the record never flips it back.
  const kept = applyAddOnStatuses(doc, new Map([[addOnChipKey("ads-connector"), "live"]]));
  assert.equal(kept, doc);

  // The pricing page: a Coming card with no price, and a Coming row with no price in the comparison.
  const page = PRICING_PAGES.find((p) => p.slug === "pricing-add-ons");
  const card = page.sections
    .find((s) => s._type === "pricingAddOns")
    .land.items.find((c) => c.id === "ads_connector");
  assert.equal(card.status, "coming");
  assert.equal(card.price, undefined);
  assert.deepEqual(card.facts, [
    { label: "Price", value: "Not on sale yet" },
    { label: "Needs", value: card.facts[1].value },
  ]);
  assert.ok(!/\{\{(price|amount):addon\.ads_connector/.test(JSON.stringify(card)));
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find(
    (s) => s._type === "pricingComparison",
  );
  assert.deepEqual(compare.priceGroup.statuses, [{ feature: "Ads connector", status: "coming" }]);
  const row = compare.groups.flatMap((g) => g.rows).find((r) => r.feature === "Ads connector");
  assert.equal(row.values.length, 4);
  assert.deepEqual(
    row.values,
    row.values.map(() => ({ text: "Not on sale yet" })),
    "no price and no included on any plan",
  );
});
