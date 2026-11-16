/**
 * Add-on status on the site (owner, 2026-11-16: own domain, payroll and WPS, Shop and Operations say
 * Live; the price book is the build lane's and still says "soon" for the first two and does not hold
 * the last two). Order of authority: the Ops status record (chip `/pricing/add-ons/<slug>`), the
 * owner's Live list, the price book, the content file. Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

const P = "../lib/marketing/content/docs/land";
const { ADD_ONS } = await import("../../../packages/academorix/domain/src/pricing-catalogue.ts");
const { ADDON_OF, ADDON_SLUGS, OWNER_LIVE_SLUGS, addOnChipKey, statusOf, statusSource } =
  await import(`${P}/addons-prices.ts`);
const { DOCS } = await import(`${P}/addons.ts`);
const { PRICING_PAGES } = await import(`${P}/pricing.ts`);
const { applyAddOnStatuses } = await import("../lib/marketing/content/addon-status-overlay.ts");

const LIVE_FOUR = ["own-domain", "payroll-wps", "shop", "operations"];
const heroOf = (slug) =>
  DOCS.find((d) => d.slug === `add-on-${slug}`).sections.find((s) => s.slug === slug && s.capsule);

test("the owner's four read Live without any record, and the list is exactly those four", () => {
  assert.deepEqual([...OWNER_LIVE_SLUGS].sort(), [...LIVE_FOUR].sort());
  for (const slug of LIVE_FOUR) {
    assert.equal(statusOf(slug, "coming"), "shipped", slug);
    assert.equal(statusSource(slug), "site-record", slug);
    const hero = heroOf(slug);
    assert.equal(hero.status, "shipped", slug);
    assert.equal(hero.notify, undefined, slug);
    assert.equal(hero.comingNote, undefined, slug);
    assert.ok(hero.action, `${slug} has its one lime action`);
  }
});

test("every other add-on still follows the price book, then the content file", () => {
  for (const slug of ADDON_SLUGS) {
    if (LIVE_FOUR.includes(slug)) continue;
    const id = ADDON_OF[slug];
    const state = id ? ADD_ONS[id].launchState : null;
    const expected =
      state === "live"
        ? "shipped"
        : state === "soon" || state === "after_launch"
          ? "coming"
          : "coming"; // unlisted / not in the price book: the fallback passed here
    assert.equal(statusOf(slug, "coming"), expected, slug);
  }
});

test("the price book never contradicts the site on the four: it says soon or has no entry, never a hidden state", () => {
  // Own domain and payroll are in the price book (today "soon": the build lane flips them to "live");
  // Shop and Operations are not in it yet. Either way the site says Live, and once the price book
  // says live the two agree without this list.
  assert.equal(ADDON_OF["own-domain"], "own_domain");
  assert.equal(ADDON_OF["payroll-wps"], "payroll");
  assert.equal(ADDON_OF.shop, null);
  assert.equal(ADDON_OF.operations, null);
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
  assert.equal(heroOf("white-label").status, "coming");
  const chips = new Map([[addOnChipKey("white-label"), "live"]]);
  const flipped = applyAddOnStatuses(addOn, chips);
  const hero = flipped.sections.find((s) => s.slug === "white-label" && s.capsule);
  assert.equal(hero.status, "shipped");
  assert.equal(hero.notify, undefined);
  // The source document is never mutated.
  assert.equal(heroOf("white-label").status, "coming");
  // No answer, no chip, or the same state: the same object.
  assert.equal(applyAddOnStatuses(addOn, null), addOn);
  assert.equal(applyAddOnStatuses(addOn, new Map()), addOn);
  assert.equal(applyAddOnStatuses(addOn, new Map([[addOnChipKey("shop"), "live"]])), addOn);
  const same = DOCS.find((d) => d.slug === "add-on-shop");
  assert.equal(applyAddOnStatuses(same, new Map([[addOnChipKey("shop"), "live"]])), same);
  // A document outside /pricing is left alone.
  const other = { path: "/safety", sections: [{ slug: "shop", status: "coming", capsule: {} }] };
  assert.equal(applyAddOnStatuses(other, chips), other);
});

test("the related cards and the pricing cards follow the record too", () => {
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
  // Shop and Operations: no chip on the card means Live; no invented price.
  for (const id of ["shop", "operations"]) {
    assert.equal(card(id).status, undefined, id);
    assert.equal(card(id).facts.find((f) => f.label === "Price").value, "Price shown at checkout");
  }
  assert.equal(card("showcase").status, "coming");
  const flipped = applyAddOnStatuses(page, new Map([[addOnChipKey("showcase-studio"), "live"]]));
  assert.equal(cardsIn(flipped).find((c) => c.id === "showcase").status, undefined);
  const back = applyAddOnStatuses(page, new Map([[addOnChipKey("shop"), "coming"]]));
  assert.equal(cardsIn(back).find((c) => c.id === "shop").status, "coming");
});
