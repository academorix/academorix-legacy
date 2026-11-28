/**
 * Legal documents (ACA-2108, ACA-2547): the terms, privacy policy and DPA the landing renders are the
 * owner-approved Markdown of the current version, `docs/legal/v1.0.1/` (v1.0 with only the
 * company's registered name corrected), word for word, in English and Arabic.
 *
 *   0. every version (v1.0 frozen as production published it, v1.0.1 current) matches its own
 *      SHA256SUMS and the domain's `LEGAL_DOCUMENTS`; v1.0.1 differs from v1.0 in the company's name
 *      only and says so in its CHANGES; v1.0 still renders to the modules production served;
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

import { COMPANY_NAME, UNREGISTERED_NAME } from "./company-name-rule.mjs";
import { docLines, md, mdContents, mdLines, toc } from "./legal-v1-lines.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const C = "../lib/marketing/content";
const { render, check, srcOf, OUT_EN, OUT_AR, SLUGS, VERSIONS, CURRENT, ARCHIVED } =
  await import("../../../tools/scripts/legal-v1.mjs");
const { LEGAL_DOCUMENTS, LEGAL_VERSION, documentsInForce } =
  await import("../../../packages/academorix/domain/src/requirements.ts");
const { LOCAL_DOCS } = await import(`${C}/local.ts`);
const { dictionaryFor, draftDoc, translate } = await import(`${C}/translate.ts`);
const { toDictionary } = await import(`${C}/dictionaries.ts`);
const { AR, arabicDoc } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_V1_STRINGS } = await import(`${C}/ar/legal-v1.generated.ts`);
const { docIndexing } = await import("../lib/marketing/indexing.ts");

const en = (slug) => LOCAL_DOCS.legal.find((d) => d.slug === slug);

test("every version matches its SHA256SUMS; v1.0 still renders to the modules production served", () => {
  assert.deepEqual(VERSIONS, ["1.0", "1.0.1"]);
  assert.deepEqual(check(), []);
  assert.deepEqual(Object.keys(ARCHIVED), ["1.0"]);
});

test("v1.0.1 is current: the version the domain records and the site serves", () => {
  assert.equal(CURRENT, "1.0.1");
  assert.equal(LEGAL_VERSION, CURRENT);
  for (const kind of ["terms", "dpa", "privacy_notice"])
    assert.equal(documentsInForce(kind)?.version, CURRENT, kind);
  assert.match(readFileSync(OUT_EN, "utf8"), /from docs\/legal\/v1\.0\.1 \(ACA-2547\)/);
  assert.match(readFileSync(OUT_AR, "utf8"), /from docs\/legal\/v1\.0\.1 \(ACA-2547\)/);
});

test("LEGAL_DOCUMENTS carries both versions, each hash its folder's SHA256SUMS", () => {
  const FILE = { terms: "terms", dpa: "dpa", privacy_notice: "privacy" };
  const sums = (version) =>
    new Map(
      readFileSync(resolve(srcOf(version), "SHA256SUMS"), "utf8")
        .trim()
        .split("\n")
        .map((l) => [l.slice(66), l.slice(0, 64)]),
    );
  assert.equal(LEGAL_DOCUMENTS.length, VERSIONS.length * 6);
  for (const d of LEGAL_DOCUMENTS)
    assert.equal(
      d.sha256,
      sums(d.version).get(`${FILE[d.kind]}.${d.locale}.md`),
      `v${d.version} ${d.kind}.${d.locale}`,
    );
});

test("v1.0.1 changes only the company's registered name, and its CHANGES says so", () => {
  for (const slug of SLUGS)
    for (const lang of ["en", "ar"]) {
      const now = md(slug, lang, "1.0.1");
      const before = md(slug, lang, "1.0");
      assert.notEqual(now, before, `${slug}.${lang}`);
      assert.equal(now.includes(UNREGISTERED_NAME), false, `${slug}.${lang}`);
      assert.equal(now.replaceAll(COMPANY_NAME, UNREGISTERED_NAME), before, `${slug}.${lang}`);
    }
  const changes = readFileSync(resolve(srcOf("1.0.1"), "CHANGES.md"), "utf8").replace(/\s+/g, " ");
  for (const phrase of [
    "corrects the company's registered name to Figentra Technologies FZ-LLC",
    "Nothing else changed.",
    "Non-material correction.",
    "becomes current when the release that carries it reaches production, with no forced re-acceptance",
    "keeps the version (1.0) and the hash it accepted",
  ])
    assert.ok(changes.includes(phrase), phrase);
});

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
