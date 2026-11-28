/**
 * Legal documents (ACA-2108, ACA-2547): the terms, privacy policy and DPA the landing renders are
 * the Markdown of the current version, v1.0.1 (`docs/legal/v1.0.1/`: the owner-approved v1.0 with
 * the company's registered name corrected), word for word, in English and Arabic; no page serves
 * the frozen v1.0 text.
 *
 *   1. the sources match their SHA256SUMS and the generated modules are current
 *      (`node tools/scripts/legal-v1.mjs --check`);
 *   2. each document, as the landing serves it from the local snapshot (`SANITY_DISABLED=1`: the
 *      English snapshot document, and its Arabic draft by the dictionary, exactly what the loader's
 *      `untranslated` returns), reads as the `.md` once Markdown syntax is stripped: same lines,
 *      same order (the summary sits in the hero, so it is compared after the version lines), and
 *      the contents list is the `.md`'s;
 *   3. Arabic is final (no notice, indexed), Russian and the other languages show the English text
 *      with the translation-pending notice, and the cookie policy, the delete-account page and the
 *      child safety standards are approved too: no draft notice, no Draft badge anywhere;
 *   4. Russian and the twelve JSON languages show the full English v1.0 text (no older translation
 *      mixed in), with the notice and noindex.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

import { docLines, md, mdContents, mdLines, toc } from "./legal-v1-lines.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const C = "../lib/marketing/content";
const { CURRENT, render, OUT_EN, OUT_AR, SLUGS } =
  await import("../../../tools/scripts/legal-v1.mjs");
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { dictionaryFor, draftDoc, translate } = await import(`${C}/translate.ts`);
const { toDictionary } = await import(`${C}/dictionaries.ts`);
const { AR, arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_V1_STRINGS } = await import(`${C}/ar/legal-v1.generated.ts`);
const { docIndexing } = await import("../lib/marketing/indexing.ts");

const en = (slug) => LOCAL_DOCS.legal.find((d) => d.slug === slug);

test("the sources match SHA256SUMS and the generated modules are current", () => {
  const out = render();
  for (const f of [OUT_EN, OUT_AR])
    assert.equal(readFileSync(f, "utf8"), out[f], `stale: run node tools/scripts/legal-v1.mjs`);
});

for (const slug of SLUGS) {
  test(`${slug}: the English page is the approved text`, () => {
    const doc = en(slug);
    assert.deepEqual(docLines(doc), mdLines(md(slug, "en")));
    assert.deepEqual(toc(doc), mdContents(md(slug, "en")));
  });

  test(`${slug}: the Arabic page is the approved text`, () => {
    const { value, missing } = arabicDoc(en(slug));
    assert.deepEqual(missing, []);
    assert.deepEqual(docLines(value), mdLines(md(slug, "ar")));
    assert.deepEqual(toc(value), mdContents(md(slug, "ar")));
  });

  test(`${slug}: final in English and Arabic, a draft in Russian`, () => {
    const doc = en(slug);
    assert.ok(!doc.seo.noIndex, "English is indexed");
    assert.ok(!doc.translationPending);
    assert.deepEqual(doc.translationFinal, ["ar"]);
    assert.doesNotMatch(docLines(doc).join("\n"), /Pending legal review|\[|for counsel/);
    assert.equal(docIndexing(doc, "en").noIndex, false);

    const ar = arabicDoc(doc).value;
    assert.equal(ar.translationPending, false);
    assert.ok(!ar.seo.noIndex, "Arabic is indexed");
    assert.equal(docIndexing(ar, "ar").noIndex, false);

    const ru = draftDoc(doc, RU, "ru").value;
    assert.equal(ru.translationPending, true);
    assert.equal(ru.seo.noIndex, true);
    assert.equal(docIndexing(ru, "ru").noIndex, true);
  });
}

/**
 * Russian and the twelve JSON languages, by locale code. `ar.json` and `ru.json` are the generated
 * asset copies of the TypeScript dictionaries (ACA-2031): Russian is `RU`, Arabic is final.
 */
const I18N = resolve(ROOT, "apps/web/public/i18n");
const OTHER = {
  ru: RU,
  ...Object.fromEntries(
    readdirSync(I18N)
      .filter((f) => f.endsWith(".json") && f !== "ar.json" && f !== "ru.json")
      .map((f) => [
        f.slice(0, -5),
        toDictionary(JSON.parse(readFileSync(resolve(I18N, f), "utf8"))),
      ]),
  ),
};

for (const slug of SLUGS)
  test(`${slug}: Russian and the twelve languages show the full English v1.0, with the notice`, () => {
    const doc = en(slug);
    assert.equal(Object.keys(OTHER).length, 13);
    for (const [locale, dict] of Object.entries(OTHER)) {
      const { value } = draftDoc(doc, dict, locale);
      assert.deepEqual(docLines(value), docLines(doc), locale);
      assert.deepEqual(value.sections, doc.sections, locale);
      assert.equal(value.translationPending, true, locale);
      assert.equal(value.seo.noIndex, true, locale);
      // the loader's on-demand languages translate with the same dictionary choice
      assert.deepEqual(
        translate(doc, dictionaryFor(doc, dict, locale)).value.sections,
        doc.sections,
      );
    }
    // Arabic keeps its approved dictionary.
    assert.equal(dictionaryFor(doc, AR, "ar"), AR);
  });

test("the cookie policy, the delete-account page and the child safety standards are approved (owner, 27 Nov)", () => {
  for (const slug of ["cookies", "delete-account", "child-safety"]) {
    const doc = en(slug);
    assert.ok(!doc.seo.noIndex, slug);
    assert.deepEqual(doc.translationFinal, ["en", "ar"], slug);
    assert.equal(doc.updated, "2026-11-27", slug);
    // No review notice, no draft wording, no effective-date placeholder anywhere in the page.
    const text = JSON.stringify(doc);
    assert.doesNotMatch(
      text,
      /Pending legal review|a draft prepared for review|to be set on approval/,
      slug,
    );
    assert.equal(doc.sections[1].blocks[0].heading, undefined, slug);
    assert.equal(docIndexing(doc, "en").noIndex, false, slug);
    const ar = arabicDoc(doc);
    assert.deepEqual(ar.missing, [], slug);
    assert.equal(ar.value.translationPending, false, slug);
    assert.ok(!ar.value.seo.noIndex, slug);
    assert.equal(docIndexing(ar.value, "ar").noIndex, false, slug);
  }
});

test("no other Arabic dictionary entry overrides the approved v1.0 Arabic", () => {
  for (const [k, v] of Object.entries(LEGAL_V1_STRINGS)) assert.equal(AR.strings[k], v, k);
});

/** Every string inside a value (documents, dictionaries). */
const stringsIn = (value) =>
  typeof value === "string"
    ? [value]
    : Array.isArray(value)
      ? value.flatMap(stringsIn)
      : value && typeof value === "object"
        ? Object.values(value).flatMap(stringsIn)
        : [];

/** The unregistered form v1.0 printed (built from its words: the company-name guard reads this file). */
const UNREGISTERED = new RegExp(["Figentra", "Technologies", "LLC"].join(" "));

test("v1.0.1 is current, and no page serves v1.0 text once it is (ACA-2547)", () => {
  assert.equal(CURRENT, "1.0.1");
  const frozen = render("1.0");
  const current = render(CURRENT);
  // The strings only v1.0 printed (English and Arabic): the sentences that named the company by
  // the unregistered form v1.0.1 corrects. Everything else is the same text in both versions.
  const now = new Set([...stringsIn(current.docs), ...current.strings.values()]);
  const onlyV10 = [...new Set([...stringsIn(frozen.docs), ...frozen.strings.values()])].filter(
    (s) => !now.has(s),
  );
  assert.ok(onlyV10.length >= 20, `v1.0 differs from v1.0.1 in ${onlyV10.length} strings`);
  for (const s of onlyV10) assert.match(s, UNREGISTERED, s);
  const served = {
    "generated modules": [readFileSync(OUT_EN, "utf8"), readFileSync(OUT_AR, "utf8")].join("\n"),
    "Arabic dictionary": JSON.stringify(AR.strings),
    "Russian dictionary": JSON.stringify(RU.strings),
    ...Object.fromEntries(
      readdirSync(I18N)
        .filter((f) => f.endsWith(".json"))
        .map((f) => [`public/i18n/${f}`, readFileSync(resolve(I18N, f), "utf8")]),
    ),
  };
  for (const slug of SLUGS) {
    const doc = en(slug);
    served[`${slug} (en)`] = JSON.stringify(doc);
    served[`${slug} (ar)`] = JSON.stringify(arabicDoc(doc).value);
    for (const [locale, dict] of Object.entries(OTHER))
      served[`${slug} (${locale})`] = JSON.stringify(draftDoc(doc, dict, locale).value);
  }
  for (const [where, text] of Object.entries(served)) {
    const found = onlyV10.filter((s) => text.includes(JSON.stringify(s).slice(1, -1)));
    assert.deepEqual(found, [], `${where} serves v1.0 text`);
    assert.doesNotMatch(text, UNREGISTERED, where);
  }
});

/*
 * The legal index (`/legal`, ACA-2108 X4): terms, privacy and DPA are v1.0, so neither the hero nor
 * their cards may call them pending, and since the owner approved the other three documents no card
 * carries a Draft badge. Both index documents are checked (`docs/pages.ts` and the landing's `docs/land/library.ts`), plus the
 * one the snapshot serves, in English, Arabic and Russian.
 */
const { CORE_PAGES } = await import(`${C}/docs/pages.ts`);
const { LAND_DOCS } = await import(`${C}/docs/land/index.ts`);

const INDEXES = {
  "docs/pages.ts": CORE_PAGES.find((d) => d._id === "page.legal"),
  "docs/land/library.ts": LAND_DOCS.find((d) => d._type === "page" && d.slug === "legal"),
  served: LOCAL_DOCS.page.find((d) => d.slug === "legal"),
};
const INDEX_LOCALES = {
  en: { of: (d) => ({ value: d, missing: [] }) },
  ar: { of: (d) => arabicDoc(d) },
  ru: { of: (d) => draftDoc(d, RU, "ru") },
};
/** "Each document is pending legal review" (before v1.0) and "a document marked Draft is still awaiting legal review" (before the approval), in en / ar / ru. */
const ALL_PENDING =
  /each document is pending|marked Draft|awaiting legal review|كل وثيقة بانتظار|Все документы ожидают/i;

for (const [where, index] of Object.entries(INDEXES))
  for (const [locale, { of }] of Object.entries(INDEX_LOCALES))
    test(`the legal index (${where}, ${locale}) shows terms, privacy and DPA as v1.0, and no document as a draft`, () => {
      assert.ok(index, `${where}: no /legal page`);
      const { value, missing } = of(index);
      if (locale !== "en") assert.deepEqual(missing, [], `${locale}: untranslated strings`);
      const hero = value.sections.find((s) => s._type === "hero");
      assert.doesNotMatch(hero.body, ALL_PENDING);
      assert.match(hero.body, /1\.0/, "the hero names version 1.0");
      const items = value.sections.find((s) => s._type === "linkGrid").items;
      const card = (slug) => items.find((i) => i.href === `/legal/${slug}`);
      for (const slug of [...SLUGS, "cookies", "delete-account", "child-safety"]) {
        assert.ok(card(slug), `${slug}: no card`);
        assert.equal(card(slug).badge, undefined, `${slug}: badge "${card(slug).badge}"`);
      }
    });
