/**
 * The content loader's shape guard (`src/constants/marketing/content/shape.constant.ts`): a Sanity page-builder
 * document is used only when the landing can draw every section in it, so an environment that reads
 * a dataset still holding the OLD-shaped pages (before the redesigned seed is imported) serves the
 * snapshot instead of a blank page. Held here:
 *   1. the renderable set is generated from the section registry and has not drifted from it;
 *   2. an old-shaped home page (types the registry no longer draws) is rejected, the snapshot's
 *      home page is accepted, as is every snapshot document;
 *   3. an old page made only of shared types is still not the redesign's structure (first section);
 *   4. a document in the new shape, or one with no snapshot twin, is untouched;
 *   5. the loader applies the guard to every dataset read path and warns once, value-free.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { LAND_DOCS } = await import(`${C}/docs/land/index.ts`);
const { RENDERABLE_SECTION_TYPES, isRenderableDoc, unknownSectionTypes, warnOldShape } =
  await import(`${C}/shape.constant.ts`);
const { registryTypes } = await import("../section-registry.mjs");
const { render, OUT } = await import("../gen-section-types.mjs");

const doc = (types) => ({
  slug: "x",
  sections: types.map((_type, i) => ({ _type, _key: `k${i}` })),
});
const landTwin = (type, slug) => LAND_DOCS.find((d) => d._type === type && d.slug === slug);

test("the renderable set is the registry's, and the generated file is current", () => {
  assert.deepEqual([...RENDERABLE_SECTION_TYPES].sort(), registryTypes());
  assert.equal(readFileSync(OUT, "utf8"), render(), "run: node scripts/gen-section-types.mjs");
  for (const t of ["homeHero", "pricingHero", "roleHero", "sportPageHero", "hero", "faq", "cta"])
    assert.ok(RENDERABLE_SECTION_TYPES.has(t), t);
});

test("an old-shaped home page is rejected, the snapshot home page accepted", () => {
  // The home page of the old design (`git show build/integrate-2026-11-15:…/docs/pages.ts`, and
  // the dataset's own copy): sections the registry no longer draws.
  const oldHome = doc([
    "personaHero",
    "facts",
    "trustLogos",
    "dayTimeline",
    "sportSwitcher",
    "safetyHighlight",
    "academyCharts",
    "aiTeaser",
    "comparison",
    "rtlDemo",
    "appShowcase",
    "pricingTeaser",
    "faq",
    "cta",
  ]);
  assert.deepEqual(unknownSectionTypes(oldHome), ["personaHero"]);
  assert.equal(isRenderableDoc(oldHome, "page", landTwin("page", "home")), false);
  // Earlier still: `homeSports` and `playerCardHolo` sections.
  assert.equal(
    isRenderableDoc(doc(["homeHero", "homeSports", "playerCardHolo", "cta"]), "page"),
    false,
  );

  const home = LOCAL_DOCS.page.find((d) => d.slug === "home");
  assert.equal(isRenderableDoc(home, "page", landTwin("page", "home")), true);
});

test("every snapshot document is accepted against its own redesign twin", () => {
  for (const type of Object.keys(LOCAL_DOCS))
    for (const d of LOCAL_DOCS[type])
      assert.equal(isRenderableDoc(d, type, landTwin(type, d.slug)), true, `${type}/${d.slug}`);
});

test("old pages built only from shared types are not the redesign's structure", () => {
  // The dataset's old pricing page: every type is still registered, but it opens with
  // `pricingPlans`; the redesign opens with `pricingHero`.
  const oldPricing = doc([
    "pricingPlans",
    "pricingEstimator",
    "pricingComparison",
    "pricingEnterprise",
    "faq",
    "cta",
  ]);
  assert.deepEqual(unknownSectionTypes(oldPricing), []);
  assert.equal(isRenderableDoc(oldPricing, "page", landTwin("page", "pricing")), false);
  // An old safety page (`safetyTracker`, `safePickup` …) and an old sport page.
  assert.equal(
    isRenderableDoc(
      doc(["safetyTracker", "safePickup", "faq", "cta"]),
      "page",
      landTwin("page", "safety"),
    ),
    false,
  );
  assert.equal(
    isRenderableDoc(
      doc(["sportHero", "sportRoles", "playerCard", "faq"]),
      "sport",
      landTwin("sport", "football"),
    ),
    false,
  );
  // An old role page of shared types opening with `solutionHero` (not the redesign's `roleHero`).
  assert.equal(
    isRenderableDoc(
      doc(["solutionHero", "painOutcome", "faq", "cta"]),
      "solution",
      landTwin("solution", "coaches"),
    ),
    false,
  );
});

test("a document in the new shape, or with no snapshot twin, is untouched", () => {
  // The redesign's own sections, edited (a section added after the hero): still drawn.
  const home = landTwin("page", "home");
  const edited = {
    ...home,
    sections: [home.sections[0], { _type: "faq", _key: "n" }, ...home.sections.slice(1)],
  };
  assert.equal(isRenderableDoc(edited, "page", home), true);
  // No redesign twin given: only the section types count.
  assert.equal(isRenderableDoc(doc(["hero", "anchorNav", "featureGrid", "cta"]), "page"), true);
  assert.equal(isRenderableDoc({ slug: "x" }, "page"), true);
  assert.equal(isRenderableDoc(doc(["hero", "mysteryBlock"]), "page"), false);
});

test("the warning is logged once per document and carries no value", () => {
  const lines = [];
  const warn = console.warn;
  console.warn = (m) => lines.push(String(m));
  try {
    warnOldShape("page", "home");
    warnOldShape("page", "home");
    warnOldShape("sport", "football");
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(lines, [
    "[content] dataset document page/home has sections this landing cannot draw; serving the snapshot until the seed is imported",
    "[content] dataset document sport/football has sections this landing cannot draw; serving the snapshot until the seed is imported",
  ]);
});

test("the loader guards every dataset read path of the page-builder types", () => {
  const src = readFileSync(
    resolve(WEB, "src", "constants", "marketing", "content", "index.ts"),
    "utf8",
  );
  assert.match(src, /guarded<T>\(toDoc\(d\)/, "getAll (English) is guarded");
  assert.match(src, /guarded<T>\(toDoc\(res\.doc\)/, "getPage (English) is guarded");
  assert.match(src, /if \(drawable\(doc\)\) translated\.set/, "getAll (other locales) is guarded");
  assert.match(src, /own && drawable\(own\)/, "getPage (other locales) is guarded");
  assert.equal((src.match(/toDoc\(/g) ?? []).length, 4, "a new toDoc call needs the guard too");
});

test("a demo page whose booking section has no booking words is rejected (ACA-2344)", () => {
  const twin = landTwin("page", "demo");
  assert.ok(twin, "the snapshot has the demo page");
  const old = { slug: "demo", sections: [{ _type: "demoBooking", _key: "booking", title: "x" }] };
  assert.equal(isRenderableDoc(old, "page", twin), false);
  assert.equal(isRenderableDoc(twin, "page", twin), true);
});

test("an apps store page imported before the search words of wave a3 is rejected (ACA-2603)", () => {
  const twin = landTwin("page", "apps-store");
  assert.ok(twin, "the snapshot has the apps store page");
  assert.equal(isRenderableDoc(twin, "page", twin), true);
  for (const word of ["try", "worksWith", "uses"]) {
    const old = structuredClone(twin);
    const home = old.sections.find((s) => s._type === "appsStoreHome");
    assert.ok(home?.search, "the apps store page holds the search band");
    delete home.search[word];
    assert.equal(isRenderableDoc(old, "page", twin), false, word);
  }
  const noSearch = structuredClone(twin);
  const home = noSearch.sections.find((s) => s._type === "appsStoreHome");
  delete home.search;
  assert.equal(isRenderableDoc(noSearch, "page", twin), false, "no search band at all");
});
