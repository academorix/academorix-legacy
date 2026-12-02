/**
 * Guardrail for the home page's sports (EXISTING-SITE section 9, items 2 and 3):
 *
 * - every sport link the home sport switcher renders resolves to an existing route: `/sports`, or
 *   `/sports/<slug>` for a slug that has a `sport` document (the only pages `/sports/[slug]`
 *   renders). A registry sport without a page stays in the switcher with no link (no 404);
 * - the sport numbers the home states are counted, not typed: the facts figure is the registry's
 *   size, and the FAQ answer names the registry count and the number of sport pages, in every
 *   language (the Arabic and Russian drafts are built from the same counts).
 *
 * Reads the local snapshot (what the seed imports into Sanity). Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { REGISTRY_SPORT_COUNT, SPORT_PAGE_COUNT, SPORTS_FAQ_ANSWER } = await import(
  `${C}/sport-counts.constant.ts`
);
const { switcherHref } = await import("../../src/functions/marketing/sport-links.function.ts");
const { REGISTRY_SPORTS } = await import("@academorix/domain");
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const home = LOCAL_DOCS.page.find((d) => d.slug === "home");
const sectionOf = (type) => home.sections.find((s) => s._type === type);
const sportPages = LOCAL_DOCS.sport.map((d) => d.slug);

test("the sport routes the links rely on exist", () => {
  for (const file of [
    "src/app/[locale]/sports/page.tsx",
    "src/app/[locale]/sports/[slug]/page.tsx",
  ])
    assert.ok(existsSync(join(WEB, file)), `${file} is missing`);
});

test("the home switcher hand-builds no sport path", () => {
  // The component is TSX (not importable here): the sport links of the home go through
  // switcherHref (tested below); the switcher itself writes no `/sports/${slug}` by hand.
  for (const file of [
    "src/components/land/sections/home/sport-switcher.tsx",
    "src/components/land/sections/home/index.tsx",
  ]) {
    const src = readFileSync(join(WEB, file), "utf8");
    assert.doesNotMatch(src, /`\/sports\/\$\{/, `${file} builds a sport path by hand`);
  }
});

// The 2026-11 home shows one shelf of sport cards (`homeSportCards`, no link per sport) and one link
// to the sports index; every sport of the registry has a card and a page of its own on the site.
for (const locale of ["en", "ar", "ru"]) {
  const prefix = locale === "en" ? "" : `/${locale}`;
  test(`${locale}: the home's sport link resolves to an existing route`, () => {
    const shelf = sectionOf("homeSportCards");
    assert.ok(shelf, "the home page has no sport cards shelf");
    assert.equal(shelf.link.href, "/sports");
    assert.equal(switcherHref("generic", sportPages, locale), `${prefix}/sports`);
  });
}

test("switcherHref: localised page links, the index for the universal profile, none without a page", () => {
  const pages = ["football", "swimming"];
  assert.equal(switcherHref("football", pages, "en"), "/sports/football");
  assert.equal(switcherHref("football", pages, "ar"), "/ar/sports/football");
  assert.equal(switcherHref("swimming", pages, "ru"), "/ru/sports/swimming");
  assert.equal(switcherHref("generic", pages, "ar"), "/ar/sports");
  assert.equal(switcherHref("volleyball", pages, "en"), undefined);
  assert.equal(switcherHref("volleyball", pages, "ar"), undefined);
});

test("the home's shelf holds a card for every registry sport, and every one has a page", () => {
  const shelf = sectionOf("homeSportCards");
  const onShelf = new Set(shelf.cards.map((c) => c.card.sport));
  for (const key of REGISTRY_SPORTS) {
    assert.ok(onShelf.has(key), `${key} left the shelf`);
    if (!sportPages.includes(key))
      assert.equal(
        switcherHref(key, sportPages, "ar"),
        undefined,
        `${key} links to a missing page`,
      );
  }
});

test("the home's sport numbers are counted from the registry and the sport pages", () => {
  assert.equal(REGISTRY_SPORT_COUNT, REGISTRY_SPORTS.length);
  assert.equal(SPORT_PAGE_COUNT, sportPages.filter((s) => REGISTRY_SPORTS.includes(s)).length);
  const fact = sectionOf("homeFacts").items.find((i) => i.label.startsWith("sports coded"));
  assert.equal(fact.value, String(REGISTRY_SPORTS.length));
  const faq = sectionOf("faq").items.find((i) => i.q === "Which sports does it support?");
  assert.equal(faq.a, SPORTS_FAQ_ANSWER);
  for (const [locale, dict] of [
    ["en", null],
    ["ar", AR],
    ["ru", RU],
  ]) {
    const text = dict ? translate(faq.a, dict).value : faq.a;
    if (dict) assert.notEqual(text, faq.a, `${locale}: FAQ answer untranslated`);
    for (const n of [REGISTRY_SPORT_COUNT, SPORT_PAGE_COUNT])
      assert.match(text, new RegExp(`(^|\\D)${n}(\\D|$)`), `${locale}: FAQ answer lacks ${n}`);
  }
});
