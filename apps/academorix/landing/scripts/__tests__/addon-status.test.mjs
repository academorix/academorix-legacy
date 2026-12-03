/**
 * Add-on status on the site (owner, 2026-11-16: every add-on is day one, so all sixteen said Live; CTO,
 * 28 Nov: the Ads connector is off sale until it connects something, so the price book says "soon" for it
 * and its page says Coming; CTO, 1 Dec, ACA-2971: Own WhatsApp number is Coming while production has no
 * WhatsApp number, listed with its price; CTO, 2 Dec, ACA-3144: Shop, Showcase studio, Workforce and
 * video analysis are Coming, read from their ACA-754 price-book entries). Order of authority: the price book's Coming first, then an
 * add-on production is not configured for, then the Ops status record (chip `/pricing/add-ons/<slug>`),
 * the owner's Live list, the price book, the content file. Run:
 * `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const P = "../../src/constants/marketing/content/docs/land";
const { ADD_ONS } =
  await import("../../../../../packages/academorix/domain/src/core/billing/pricing-catalogue.ts");
const {
  ADDON_OF,
  ADDON_SLUGS,
  OWNER_LIVE_SLUGS,
  PRICE_BOOK_ID,
  SLUG_OF_PRICE_BOOK_ID,
  addOnChipKey,
  statusOf,
  statusSource,
  tableOf,
} = await import(`${P}/addons-prices.constant.ts`);
const { DOCS } = await import(`${P}/addons.constant.ts`);
const { PRICING_PAGES } = await import(`${P}/pricing.constant.ts`);
const { applyAddOnStatuses } =
  await import("../../src/constants/marketing/content/addon-status-overlay.constant.ts");
const { DOCS: GROW_DOCS } = await import(`${P}/tours-grow.constant.ts`);
const { OG_FRAME_WORDS } = await import("../../src/functions/marketing/og/words.function.ts");
const { ogAddOnFrame } = await import("../../src/functions/marketing/og/addon-frame.function.ts");
const { DOCS: INTEGRATION_DOCS } = await import(`${P}/integrations.constant.ts`);
const { integrationBySlug } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const { DEMO_HREF, START_TRIAL_HREF } =
  await import("../../src/functions/marketing/site.function.ts");
const { storeAppStatus } = await import("../../src/functions/apps-store/store-status.function.ts");
const { addOnStoreStatus } =
  await import("../../../../../packages/academorix/domain/src/core/site/app-install.ts");
const { storeAddOnConfig } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");
const STORE_CATALOGUE = JSON.parse(
  readFileSync(
    new URL("../../src/functions/apps-store/catalogue.generated.json", import.meta.url),
    "utf8",
  ),
);

/**
 * Off sale: the price book marks them Coming (the Ads connector, CTO 28 Nov; video analysis, an ACA-754
 * entry, CTO 2 Dec ACA-3144). Shop, Showcase studio and Workforce are on sale since ACA-3030 (owner
 * decision 2 Dec, FIG-88).
 */
const COMING = ["ads-connector", "video-analysis"];
/** On sale in the price book, but production has no configuration for it yet (ACA-2971). */
const NOT_CONFIGURED = ["whatsapp-number"];
const ALL_LIVE = ADDON_SLUGS.filter((s) => !COMING.includes(s) && !NOT_CONFIGURED.includes(s));
const heroOf = (slug) =>
  DOCS.find((d) => d.slug === `add-on-${slug}`).sections.find((s) => s.slug === slug && s.capsule);

test("every add-on on sale reads Live without any record; the sixteen are those and the Coming ones", () => {
  assert.equal(ADDON_SLUGS.length, 16);
  // The Coming list is the price book's, not a hand list beside it.
  assert.deepEqual(
    ADDON_SLUGS.filter((s) => ADDON_OF[s] && ADD_ONS[ADDON_OF[s]].launchState === "soon").sort(),
    [...COMING].sort(),
  );
  assert.equal(ALL_LIVE.length + COMING.length + NOT_CONFIGURED.length, 16);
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
  const text = JSON.stringify(
    DOCS.filter((d) => ![...COMING, ...NOT_CONFIGURED].some((s) => d.slug === `add-on-${s}`)),
  );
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

test("the price book never contradicts the site: every page has its entry, and its status is the site's", () => {
  // ACA-754 put Shop, Showcase, Workforce (`operations`) and video analysis in the price book, unpriced
  // and `soon`; ACA-3144 maps their pages to them, so no page is left to a hand-kept status.
  assert.equal(ADDON_OF["own-domain"], "own_domain");
  assert.equal(ADDON_OF["payroll-wps"], "payroll");
  assert.equal(ADDON_OF.shop, "shop");
  assert.equal(ADDON_OF["showcase-studio"], "showcase");
  assert.equal(ADDON_OF.workforce, "operations");
  assert.equal(ADDON_OF["video-analysis"], "video_analysis");
  for (const slug of ADDON_SLUGS) {
    const id = ADDON_OF[slug];
    assert.ok(id && Object.hasOwn(ADD_ONS, id), `${slug} has a price-book entry`);
    if (ADD_ONS[id].launchState === "soon") {
      assert.equal(statusOf(slug, "live"), "coming", slug);
      assert.equal(statusSource(slug), "price-book", slug);
    }
  }
});

test("the Ops record wins in both directions, below the price book's Coming", () => {
  assert.equal(statusOf("e-signatures", "coming", "coming"), "coming");
  assert.equal(statusOf("white-label", "coming", "live"), "shipped");
  assert.equal(statusOf("e-signatures", "coming", "beta_invite"), "beta");
  assert.equal(statusOf("e-signatures", "coming", null), "shipped");
  // An add-on the price book has Coming stays Coming whatever the record says (ACA-3144).
  for (const record of [null, "live", "beta_invite"])
    assert.equal(statusOf("video-analysis", "live", record), "coming", String(record));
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
    (s) => s._type === "addOnRelated" && s.items.some((i) => i.slug === "own-domain"),
  );
  assert.equal(related.items.find((i) => i.slug === "own-domain").status, "shipped");
  const doc = { path: "/pricing/add-ons/x", sections: [related] };
  const out = applyAddOnStatuses(doc, new Map([[addOnChipKey("own-domain"), "coming"]]));
  assert.equal(out.sections[0].items.find((i) => i.slug === "own-domain").status, "coming");

  const page = PRICING_PAGES.find((p) => p.slug === "pricing-add-ons");
  const cards = page.sections.find((s) => s._type === "pricingAddOns");
  const card = (id) => cards.land.items.find((c) => c.id === id);
  const cardsIn = (d) => d.sections.find((s) => s._type === "pricingAddOns").land.items;
  // Every card on sale is Live (no chip on a card means Live); the Coming ones (the price book's, and
  // Own WhatsApp number's, ACA-2971) say Coming.
  const comingCards = ["ads_connector", "whatsapp_number", "video-analysis"];
  for (const c of cards.land.items)
    assert.equal(c.status, comingCards.includes(c.id) ? "coming" : undefined, c.id);
  // Video analysis: no price and nothing included (ACA-3144); its card id is its page's.
  assert.equal(
    card("video-analysis").facts.find((f) => f.label === "Price").value,
    "Not on sale yet",
  );
  assert.ok(!card("video-analysis").facts.some((f) => f.label === "Included on"));
  // Shop, Showcase and Workforce are on sale (ACA-3030): each card shows a price, never "Not on
  // sale yet". The Workforce card id is the price book's (`operations`).
  for (const id of ["shop", "operations", "showcase"]) {
    const price = card(id).facts.find((f) => f.label === "Price");
    assert.ok(price && price.value !== "Not on sale yet", id);
  }
  const back = applyAddOnStatuses(page, new Map([[addOnChipKey("white-label"), "coming"]]));
  assert.equal(cardsIn(back).find((c) => c.id === "white_label").status, "coming");
  const live = applyAddOnStatuses(page, new Map([[addOnChipKey("live-streaming"), "coming"]]));
  assert.equal(cardsIn(live).find((c) => c.id === "live_streaming").status, "coming");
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
  // Its price table would say "Not on sale yet" in every cell, so its page shows none (r3), and the
  // page navigation has no Pricing topic to lead to it; every page on sale keeps its table.
  for (const c of tableOf("ads-connector").rows[0].cells)
    assert.deepEqual(c, { text: "Not on sale yet", kind: "no" });
  assert.equal(
    doc.sections.find((s) => s._type === "addOnPricing"),
    undefined,
  );
  assert.ok(!doc.sections.some((s) => s.anchor === "pricing"), "no #pricing section");
  for (const d of DOCS.filter((x) => !COMING.some((s) => x.slug === `add-on-${s}`)))
    assert.ok(
      d.sections.some((s) => s._type === "addOnPricing"),
      `${d.slug} keeps its table`,
    );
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
  assert.deepEqual(
    compare.priceGroup.statuses.find((x) => x.feature === "Ads connector"),
    { feature: "Ads connector", status: "coming" },
  );
  const row = compare.groups.flatMap((g) => g.rows).find((r) => r.feature === "Ads connector");
  assert.equal(row.values.length, 4);
  assert.deepEqual(
    row.values,
    row.values.map(() => ({ text: "Not on sale yet" })),
    "no price and no included on any plan",
  );
});

test("the Ads connector page has nothing to buy and offers no demo of it (r2)", () => {
  const doc = DOCS.find((d) => d.slug === "add-on-ads-connector");
  const need = doc.sections.find((s) => s._type === "addOnNeeds");
  assert.equal(need.title, "What it will need");
  // "Add it in Apps: The owner switches on the Ads connector" goes, and so does "Add the add-on".
  assert.ok(need.steps, "the steps that remain stay");
  assert.equal(need.steps.title, "When it opens");
  assert.ok(!need.steps.items.some((i) => i.title === "Add it in Apps"));
  assert.ok(!need.third.rows.some((r) => r.what === "Add the add-on"));
  const text = JSON.stringify(doc);
  assert.ok(!text.includes("switches on the Ads connector"));
  assert.ok(!text.includes("Book a demo"), "no Book a demo anywhere on its page");
  const closing = doc.sections.find((s) => s._key === "closing");
  assert.deepEqual(closing.primary, {
    label: "See all add-ons",
    href: "/pricing/add-ons",
    variant: "primary",
  });
  // A page on sale keeps its steps and its demo.
  const live = DOCS.find((d) => d.slug === "add-on-live-streaming");
  const liveNeed = live.sections.find((s) => s._type === "addOnNeeds");
  assert.ok(liveNeed.steps.items.some((i) => i.title === "Add it in Apps"));
  assert.ok(JSON.stringify(live).includes("Book a demo"));
});

test("/product/apps sends people to the Apps store, where the Ads connector is Coming with no price (r2)", () => {
  // The page's 'Add-ons and prices' table is gone (ACA-2608): /product/apps is the Apps store's
  // landing, and the store's catalogue (`catalogue.generated.json`, from the price book) is where an
  // add-on's status and price are drawn. The Ads connector there is Coming in every environment,
  // with no offer (no price, nothing included) and nothing to install.
  const apps = GROW_DOCS.find((d) => d.slug === "product-apps");
  assert.deepEqual(
    apps.sections.map((s) => s._type),
    ["appsLanding"],
  );
  const ads = STORE_CATALOGUE.entries.find((e) => e.id === "ads-connector");
  assert.deepEqual(ads.ref, { kind: "addOn", id: "ads_connector" });
  for (const env of ["development", "staging", "production"]) {
    assert.deepEqual(ads.availability[env], { status: "coming" }, env);
    assert.equal(storeAppStatus({ kind: "addOn", id: "ads_connector" }, env), "coming", env);
  }
  assert.ok(!/addon\.ads_connector\./.test(JSON.stringify(ads)), "no price key of it");
  // The price book's Coming is the only Coming in every environment: every other add-on of the store
  // is Live where its pilot flag and configuration allow (development), and production's Coming of
  // a piloted add-on is its flag's, not the price book's.
  for (const e of STORE_CATALOGUE.entries.filter((x) => x.ref.kind === "addOn" && x !== ads)) {
    assert.equal(ADD_ONS[e.ref.id]?.launchState ?? "live", "live", e.id);
    assert.notEqual(e.availability.development.status, "coming", e.id);
  }
});

test("/product/marketing #ads says Coming, in the future tense, with nothing to connect today (r2)", () => {
  const page = GROW_DOCS.find((d) => d.slug === "product-marketing");
  const ads = page.sections.find((s) => s.anchor === "ads");
  assert.equal(ads.status, "coming");
  assert.match(ads.lede, /^Coming: the Ads connector is not on sale yet\./);
  const text = JSON.stringify(page);
  assert.ok(
    !text.includes("Connect your ad accounts"),
    "no 'Connect your ad accounts' as if working",
  );
  const figure = page.sections
    .flatMap((s) => s.figures ?? [])
    .find((f) => f.title === "The Ads app");
  assert.match(figure.body, /^Coming\./);
  const check = page.sections
    .flatMap((s) => s.groups ?? [])
    .flatMap((g) => g.items ?? [])
    .find((i) => i.text === "The Ads app and hashed audiences");
  assert.equal(check.status, "coming");
});

test("the share picture of a Coming add-on draws Coming and 'Not on sale yet', never a price (r2)", () => {
  for (const [locale, words] of Object.entries(OG_FRAME_WORDS)) {
    const frame = ogAddOnFrame("ads_connector", words);
    assert.equal(frame.price, null, locale);
    assert.deepEqual(frame.chip, { text: words.addon.coming.chip, tone: "muted" }, locale);
    assert.deepEqual(frame.lines, words.addon.coming.lines, locale);
    for (const l of words.addon.lines) assert.ok(!frame.lines.includes(l), `${locale}: ${l}`);
  }
  assert.equal(OG_FRAME_WORDS.en.addon.coming.lines[0], "Not on sale yet");
  // An add-on on sale keeps its price and its lines.
  const own = ogAddOnFrame("white_label", OG_FRAME_WORDS.en);
  assert.equal(own.chip, null);
  assert.ok(own.price && own.price.minor > 0);
  assert.deepEqual(own.lines, OG_FRAME_WORDS.en.addon.lines);
});

/** A page's sections without the integrations' shared words (every provider's card line). */
const ownSections = (doc) => doc.sections.filter((x) => x._type !== "integrationsWords");
const wordsEntry = (doc, slug) =>
  doc.sections.find((x) => x._type === "integrationsWords").entries.find((e) => e.slug === slug);

test("the Meta and TikTok integration pages show the Ads connector Coming: no Free, no every plan, nothing to buy (r3)", () => {
  const about = { label: "About the Ads connector", href: "/pricing/add-ons/ads-connector" };
  for (const slug of ["meta", "tiktok"]) {
    const entry = integrationBySlug(slug);
    assert.deepEqual(entry.price, { kind: "addOn", addOn: "ads_connector" }, slug);
    assert.equal(entry.status, "coming", slug);
    const doc = INTEGRATION_DOCS.find((d) => d.path === `/integrations/${slug}`);
    // The card line: Coming, future tense, no price and never "Free".
    const card = wordsEntry(doc, slug);
    assert.equal(card.price, "Not on sale yet", slug);
    assert.match(card.blurb, /^Coming: .* will /, slug);
    const hero = doc.sections.find((x) => x._type === "integrationHero");
    assert.deepEqual(hero.chips, ["Ads and social", "Not on sale yet"], slug);
    assert.deepEqual(hero.primary, about, slug);
    assert.equal(hero.secondary, undefined, `${slug}: no trial beside it`);
    assert.match(
      hero.body,
      / will .* It is not on sale yet, and nothing is charged before it opens\.$/,
    );
    const body = doc.sections.find((x) => x._type === "integrationBody");
    assert.equal(body.side.price, "Not on sale yet", slug);
    assert.deepEqual(body.side.primary, about, slug);
    assert.equal(
      body.side.facts.find((f) => f.label === "Plans").value,
      "Pro or higher, when it opens",
    );
    const close = doc.sections.find((x) => x._type === "integrationsClose");
    assert.deepEqual(close.primary, { label: "Browse all integrations", href: "/integrations" });
    assert.deepEqual(close.secondary, about);
    const text = JSON.stringify(ownSections(doc));
    for (const bad of [
      /every plan/i,
      /free to connect/i,
      /never metered/i,
      /\bFree\b/,
      /Book a demo/,
      /free trial/i,
    ])
      assert.ok(!bad.test(text), `${slug}: ${bad}`);
    for (const href of [DEMO_HREF, START_TRIAL_HREF])
      assert.ok(!text.includes(`"href":"${href}"`), `${slug}: a link to ${href}`);
  }
  // A provider on sale keeps its own words: Stripe is free on every plan, with the demo and the trial.
  const stripe = INTEGRATION_DOCS.find((d) => d.path === "/integrations/stripe");
  assert.equal(wordsEntry(stripe, "stripe").price, "Free · every plan");
  const hero = stripe.sections.find((x) => x._type === "integrationHero");
  assert.equal(hero.primary.href, DEMO_HREF);
  assert.equal(hero.secondary.href, START_TRIAL_HREF);
});

test("/integrations no longer says every connection is free on every plan or never metered (r3)", () => {
  const doc = INTEGRATION_DOCS.find((d) => d.path === "/integrations");
  const text = JSON.stringify({ seo: doc.seo, sections: ownSections(doc) });
  for (const bad of [/every plan/i, /free to connect/i, /never metered/i])
    assert.ok(!bad.test(text), String(bad));
  for (const slug of ["meta", "tiktok"]) {
    const card = wordsEntry(doc, slug);
    assert.equal(card.price, "Not on sale yet", slug);
    assert.match(card.blurb, /^Coming: /, slug);
  }
  const words = doc.sections.find((x) => x._type === "integrationsWords");
  assert.match(
    words.categories.find((c) => c.key === "ads").lede,
    /^Coming with the Ads connector: /,
  );
});

test("Own WhatsApp number is Coming until production has a WhatsApp number, and stays listed with its price (ACA-2971)", () => {
  assert.equal(ADD_ONS.whatsapp_number.launchState, "live", "the price book still sells it");
  assert.ok(!OWNER_LIVE_SLUGS.includes("whatsapp-number"));
  for (const record of [null, "live", "beta_invite", "coming"])
    assert.equal(statusOf("whatsapp-number", "live", record), "coming", String(record));
  assert.equal(statusSource("whatsapp-number"), "production-config");

  const doc = DOCS.find((d) => d.slug === "add-on-whatsapp-number");
  const hero = heroOf("whatsapp-number");
  assert.equal(hero.status, "coming");
  assert.equal(hero.action, undefined);
  assert.equal(hero.notify.list, "addon-whatsapp-number");
  // Listed with its price: the capsule and the price table keep it.
  assert.match(JSON.stringify(hero.capsule), /\{\{price:addon\.whatsapp_number\./);
  assert.ok(
    doc.sections.some((s) => s._type === "addOnPricing"),
    "keeps its price table",
  );
  // Nothing switches it on and nothing offers a demo of it.
  const need = doc.sections.find((s) => s._type === "addOnNeeds");
  assert.equal(need.title, "What it will need");
  assert.equal(need.steps.title, "When it opens");
  assert.ok(!need.steps.items.some((i) => i.title === "Add it in Apps"));
  assert.match(need.plan.text, /Nothing is charged before it opens\.$/);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes("Book a demo"));
  assert.ok(!text.includes("switches on Own WhatsApp number"));
  const kept = applyAddOnStatuses(doc, new Map([[addOnChipKey("whatsapp-number"), "live"]]));
  assert.equal(kept, doc, "a Live chip from the record never flips it");

  // The pricing card: the Coming chip beside its price; the comparison rows of the add-on and of the
  // plans' WhatsApp allowance carry the Coming chip.
  const page = PRICING_PAGES.find((p) => p.slug === "pricing-add-ons");
  const card = page.sections
    .find((s) => s._type === "pricingAddOns")
    .land.items.find((c) => c.id === "whatsapp_number");
  assert.equal(card.status, "coming");
  assert.match(
    card.facts.find((f) => f.label === "Price").value,
    /\{\{price:addon\.whatsapp_number/,
  );
  const compare = PRICING_PAGES.flatMap((p) => p.sections).find(
    (s) => s._type === "pricingComparison",
  );
  for (const feature of ["Own WhatsApp number", "WhatsApp messages"]) {
    assert.deepEqual(
      compare.priceGroup.statuses.find((x) => x.feature === feature),
      { feature, status: "coming" },
      feature,
    );
    assert.ok(
      compare.groups.flatMap((g) => g.rows).some((r) => r.feature === feature),
      `${feature} stays listed`,
    );
  }

  // The landing is Coming whatever the environment: it reads production's configuration.
  for (const record of [null, "live", "beta_invite", "coming"])
    assert.equal(statusOf("whatsapp-number", "live", record), "coming", String(record));

  // The Apps store (which /product/apps sends people to since ACA-2608) and the console's server
  // (`addOnStoreStatus`) read their OWN environment's configuration (ACA-2971 lt5): Own WhatsApp
  // number is Coming in production, whatever the Ops record says, and Live in staging and
  // development, whose WhatsApp phone number id is set (Meta's test number), in the status source
  // and in the generated catalogue the store serves. The WhatsApp connection (the integrations
  // directory) stays Coming everywhere.
  const want = { development: "live", staging: "live", production: "coming" };
  for (const env of ["development", "staging", "production"]) {
    for (const chip of [null, "live"]) {
      const record = chip ? new Map([[addOnChipKey("whatsapp-number"), chip]]) : null;
      assert.equal(
        storeAppStatus({ kind: "addOn", id: "whatsapp_number" }, env, { record }),
        want[env],
        `${env} ${chip}`,
      );
      assert.equal(
        addOnStoreStatus("whatsapp_number", chip, true, storeAddOnConfig(env)),
        want[env],
        `${env} ${chip}`,
      );
    }
    assert.equal(storeAppStatus({ kind: "connection", slug: "whatsapp" }, env), "coming", env);
    const number = STORE_CATALOGUE.entries.find((e) => e.id === "whatsapp-number");
    assert.equal(number.availability[env].status, want[env], `whatsapp-number ${env}`);
    const connection = STORE_CATALOGUE.entries.find((e) => e.id === "whatsapp");
    assert.equal(connection.availability[env].status, "coming", `whatsapp ${env}`);
  }
});
