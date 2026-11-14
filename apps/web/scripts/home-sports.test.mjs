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
 * Reads the local snapshot (what the seed imports into Sanity). Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const C = "../lib/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { REGISTRY_SPORT_COUNT, SPORT_PAGE_COUNT, SPORTS_FAQ_ANSWER } = await import(
  `${C}/sport-counts.ts`
);
const { switcherHref } = await import("../lib/marketing/sport-links.ts");
const { REGISTRY_SPORTS } = await import("@academorix/domain");
const { translate } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const home = LOCAL_DOCS.page.find((d) => d.slug === "home");
const sectionOf = (type) => home.sections.find((s) => s._type === type);
const sportPages = LOCAL_DOCS.sport.map((d) => d.slug);

test("the sport routes the links rely on exist", () => {
  for (const file of ["app/[locale]/sports/page.tsx", "app/[locale]/sports/[slug]/page.tsx"])
    assert.ok(existsSync(join(WEB, file)), `${file} is missing`);
});

test("the home switcher builds its links with switcherHref", () => {
  // The component is TSX (not importable here): make sure it uses the tested function and has
  // no hand-built sport path left.
  const src = readFileSync(join(WEB, "components/marketing/home/sections.tsx"), "utf8");
  assert.match(src, /href: switcherHref\(slug, pages, site\.locale\)/);
  assert.doesNotMatch(src, /`\/sports\/\$\{/);
});

for (const locale of ["en", "ar", "ru"]) {
  const prefix = locale === "en" ? "" : `/${locale}`;
  test(`${locale}: every sport link on the home resolves to an existing route`, () => {
    const switcher = sectionOf("sportSwitcher");
    assert.ok(switcher, "the home page has no sport switcher");
    const dead = [];
    for (const slug of switcher.sports) {
      const href = switcherHref(slug, sportPages, locale);
      if (href === undefined) continue;
      const page = href.match(new RegExp(`^${prefix}/sports/([^/?#]+)$`))?.[1];
      if (href !== `${prefix}/sports` && !(page && sportPages.includes(page)))
        dead.push(`${slug} → ${href}`);
    }
    assert.deepEqual(dead, []);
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

test("registry sports without a page stay in the switcher, unlinked", () => {
  const switcher = sectionOf("sportSwitcher");
  for (const key of REGISTRY_SPORTS) {
    assert.ok(switcher.sports.includes(key), `${key} left the switcher`);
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
  const fact = sectionOf("facts").items.find((i) => i.label.startsWith("sports coded"));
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
