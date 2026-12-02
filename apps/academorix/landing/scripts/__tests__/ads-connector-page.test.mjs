/**
 * The Ads connector page, rebuilt from the boards LandAddOnAdsConnectorV2P1 to P3 (ACA-1521, 29 Nov):
 *   1. the Coming state comes from the status source (the price book's "soon" wins over any Ops
 *      record): Coming hero with the notify dialog, no price, no Book a demo, nothing to buy;
 *   2. Meta only (CTO 29 Nov): the page names Meta and no other channel anywhere (no Google, no
 *      TikTok, no Snapchat; the console's Channels tab lists the ones being built);
 *   3. the page's own sections are the V2 ones, in order, with the locked under-18 row in the hero;
 *   4. every English string the page shows has an Arabic and a Russian translation.
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const P = "../../src/constants/marketing/content/docs/land";
const { DOCS } = await import(`${P}/addons.constant.ts`);
const { statusOf, statusSource } = await import(`${P}/addons-prices.constant.ts`);
const { applyAddOnStatuses } =
  await import("../../src/constants/marketing/content/addon-status-overlay.constant.ts");
const { addOnChipKey } = await import(`${P}/addons-prices.constant.ts`);
const { translate } = await import("../../src/constants/marketing/content/translate.constant.ts");
const { AR } = await import("../../src/constants/marketing/content/ar/index.ts");
const { RU } = await import("../../src/constants/marketing/content/ru/index.ts");

const doc = DOCS.find((d) => d.slug === "add-on-ads-connector");
const section = (type) => doc.sections.find((s) => s._type === type);
const text = JSON.stringify(doc);

test("the page is Coming from the status source, whatever the Ops record says", () => {
  assert.equal(statusSource("ads-connector"), "price-book");
  for (const record of [null, "live", "beta_invite", "coming"])
    assert.equal(statusOf("ads-connector", "live", record), "coming", String(record));
  const hero = section("aoAdsHero");
  assert.equal(hero.status, "coming");
  assert.equal(hero.action, undefined);
  assert.equal(hero.notify.list, "addon-ads-connector");
  assert.ok(hero.comingNote);
  assert.equal(applyAddOnStatuses(doc, new Map([[addOnChipKey("ads-connector"), "live"]])), doc);
  // Nothing sells it: no price token of its own (the related cards carry the other add-ons'), no
  // amount, no demo of it.
  assert.ok(!/\{\{(price|amount):addon\.ads_connector/.test(text));
  assert.ok(!/\b(AED|SAR|USD)\s?\d/.test(text));
  assert.ok(!/\d{1,3}(,\d{3})*\.\d{2}/.test(text), "no amount with two decimals");
  assert.ok(!text.includes("Book a demo"));
  assert.equal(section("addOnPricing"), undefined);
});

test("Meta only: the page names Meta and no other channel", () => {
  const channels = section("aoAdsChannels");
  assert.equal(channels.meta.name, "Meta");
  assert.equal(channels.others, undefined, "no list of other channels on the landing");
  for (const other of [/google/i, /tiktok/i, /snap/i, /gclid/, /linkedin/i, /\bX ads\b/])
    assert.ok(!other.test(text), `the page names ${other}`);
  assert.match(section("aoAdsConsent").quote, /with Meta, so it can report/);
  const faq = section("addOnQuestions").items.find((q) => q.q === "Which channels does it use?");
  assert.equal(faq.a, "Meta: Facebook and Instagram, from your academy's own ad account.");
});

test("the page's own sections are the V2 boards', with the locked under-18 row", () => {
  const own = doc.sections.map((s) => s._type).filter((t) => t.startsWith("aoAds"));
  assert.deepEqual(own, [
    "aoAdsHero",
    "aoAdsSteps",
    "aoAdsChannels",
    "aoAdsMoney",
    "aoAdsLeaves",
    "aoAdsConsent",
  ]);
  const hero = section("aoAdsHero");
  assert.equal(hero.title, "Your account, your spend");
  assert.equal(hero.boost.steps[hero.boost.current], "Audience");
  assert.equal(hero.boost.lock.title, "Never people under 18");
  assert.equal(hero.boost.lock.chip, "Can't be changed");
  assert.equal(section("aoAdsSteps").steps.length, 4);
  assert.match(section("aoAdsMoney").never.text, /Never holds ad money/);
});

test("every English string of the page has an Arabic and a Russian translation", () => {
  for (const [name, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const { missing } = translate(doc, dict);
    assert.deepEqual(
      missing.map((m) => m.text),
      [],
      `${name}: untranslated strings on the Ads connector page`,
    );
  }
});
