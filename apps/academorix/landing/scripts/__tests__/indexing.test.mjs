/** Indexing rules of the marketing site (SEO audit L2–L4): src/functions/marketing/indexing.function.ts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { docIndexing, indexableLocales, lastModifiedOf } =
  await import("../../src/functions/marketing/indexing.function.ts");
const { defineShareMeta } = await import("../../src/functions/marketing/share-meta.function.ts");

const LOCALES = ["en", "ar", "ru"];
const page = (extra = {}) => ({ _type: "page", seo: {}, ...extra });
const legal = (extra = {}) => ({ _type: "legal", seo: {}, ...extra });

test("L2: a page standing in English is noindex, with no cross-language canonical", () => {
  const fallback = page({ translationPending: true, englishFallback: true });
  // One signal: noindex. The canonical stays its own URL (review C3).
  assert.deepEqual(docIndexing(fallback, "ar"), { noIndex: true, canonicalLocale: "ar" });
  assert.deepEqual(docIndexing(fallback, "ru"), { noIndex: true, canonicalLocale: "ru" });
  for (const doc of [fallback, legal(), page(), page({ seo: { noIndex: true } })])
    for (const l of LOCALES)
      assert.equal(docIndexing(doc, l).canonicalLocale, l, "a canonical never crosses languages");
  // The English page itself, and a real translation, are indexable and self-canonical.
  assert.deepEqual(docIndexing(page(), "en"), { noIndex: false, canonicalLocale: "en" });
  assert.deepEqual(docIndexing(page(), "ar"), { noIndex: false, canonicalLocale: "ar" });
  // A translation with a few strings still in English is a translation, not a copy.
  assert.equal(docIndexing(page({ translationPending: true }), "ar").noIndex, false);
});

test("L3: a translated legal document is noindex in code, whatever its CMS field says", () => {
  assert.equal(docIndexing(legal({ seo: { noIndex: false } }), "ar").noIndex, true);
  assert.equal(docIndexing(legal(), "ru").noIndex, true);
  assert.equal(docIndexing(legal(), "en").noIndex, false);
});

test("L3: a legal translation approved as final (translationFinal) is indexed in that locale only", () => {
  const v1 = legal({ translationFinal: ["ar"] });
  assert.equal(docIndexing(v1, "ar").noIndex, false);
  assert.equal(docIndexing(v1, "ru").noIndex, true);
  assert.equal(docIndexing(v1, "fr").noIndex, true);
  assert.equal(
    docIndexing(legal({ translationFinal: ["ar"], englishFallback: true }), "ar").noIndex,
    true,
  );
  assert.deepEqual(indexableLocales({ en: v1, ar: v1, ru: v1 }, LOCALES), ["en", "ar"]);
});

test("a document's own noindex still holds in every locale", () => {
  for (const l of LOCALES)
    assert.equal(docIndexing(page({ seo: { noIndex: true } }), l).noIndex, true);
});

test("hreflang and the sitemap list only the locales a page is indexable in", () => {
  const fallback = page({ englishFallback: true });
  assert.deepEqual(indexableLocales({ en: page(), ar: page(), ru: fallback }, LOCALES), [
    "en",
    "ar",
  ]);
  assert.deepEqual(indexableLocales({ en: legal(), ar: legal(), ru: legal() }, LOCALES), ["en"]);
  assert.deepEqual(indexableLocales({ en: page(), ar: null }, LOCALES), ["en"]);
  // English noindex: nothing is listed.
  assert.deepEqual(
    indexableLocales({ en: page({ seo: { noIndex: true } }), ar: page() }, LOCALES),
    [],
  );
});

test("share meta: canonical can point at English; hreflang lists only the given locales", () => {
  const m = defineShareMeta({
    path: "/pricing",
    locale: "ar",
    title: "T",
    description: "D",
    alternates: true,
    alternateLocales: ["en", "ar"],
  });
  assert.deepEqual(Object.keys(m.alternates.languages).sort(), ["ar", "en", "x-default"]);
  assert.deepEqual(m.openGraph.alternateLocale, ["en_AE"]);
  const copy = defineShareMeta({
    path: "/pricing",
    locale: "ru",
    title: "T",
    description: "D",
    canonicalLocale: "en",
  });
  assert.match(copy.alternates.canonical, /\/pricing$/);
  assert.equal(/\/ru\//.test(copy.alternates.canonical), false);
  assert.equal(copy.alternates.languages, undefined);
});

test("L4: lastmod is the document's own date, and absent when it has none", () => {
  assert.equal(
    lastModifiedOf({ _updatedAt: "2026-10-02T08:00:00Z", updated: "2026-01-01" }),
    "2026-10-02T08:00:00Z",
  );
  assert.equal(lastModifiedOf({ updated: "2026-09-14" }), "2026-09-14");
  assert.equal(lastModifiedOf({ publishedAt: "2026-08-01" }), "2026-08-01");
  assert.equal(lastModifiedOf({ date: "2026-07-01T10:00:00+04:00" }), "2026-07-01T10:00:00+04:00");
  assert.equal(lastModifiedOf({ title: "No date" }), undefined);
  assert.equal(lastModifiedOf({ updated: "September 2026" }), undefined);
});

test("the sitemap and the metadata use the rules; the sitemap never stamps 'now'", () => {
  const sitemap = readFileSync(new URL("../../src/app/sitemap.ts", import.meta.url), "utf8");
  assert.equal(/new Date\(\)|Date\.now\(\)/.test(sitemap), false);
  assert.match(sitemap, /indexableLocales\(e\.docs, LOCALES\)/);
  assert.match(sitemap, /lastModifiedOf\(/);
  const seo = readFileSync(
    new URL("../../src/functions/marketing/seo.function.ts", import.meta.url),
    "utf8",
  );
  assert.match(seo, /docIndexing\(opts\.doc, locale\)/);
  assert.match(seo, /canonicalLocale: indexing\.canonicalLocale/);
  // The loader marks an English stand-in in all four places it creates one (the fourth: an Arabic or
  // Russian dictionary that cannot be read, ACA-2031).
  const loader = readFileSync(
    new URL("../../src/constants/marketing/content/index.ts", import.meta.url),
    "utf8",
  );
  assert.equal(loader.match(/englishFallback: true/g)?.length, 4);
  assert.equal(
    loader.match(/translationPending: true/g)?.length,
    loader.match(/englishFallback: true/g)?.length,
  );
});
