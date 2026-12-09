/**
 * The legal pages are pinned to the repository (27 Nov 2026, `src/constants/marketing/content/legal-pin.constant.ts`):
 * every `/legal/*` page and the /legal index, in every language the site serves, is the versioned
 * repo copy, and Sanity never serves legal text. The dataset's legal documents went stale after
 * v1.0 (a former company form, licence details and an earlier hosting region), and the content
 * shape check accepts them, so the loader must not read them at all.
 *
 * Held here through the REAL loader (`getPage` / `getAll` of `src/constants/marketing/content/index.ts`) with
 * Sanity switched ON and its fetch replaced by a stub that answers stale legal text for every read
 * (a former company form, "hosted in the European Union (Encore Cloud, Ireland region)" in English,
 * Arabic and Russian). For every legal slug, the /legal index and every one of the 15 languages:
 *
 *   1. the loader never asks Sanity for a `legal` document or the /legal index (no `fetchDoc` or
 *      list read of them), while it does read Sanity for the other page types;
 *   2. the served text holds no former company form or licence detail (`COMPANY_FORMS`, the
 *      company-name rule), no "European Union" / "Ireland" and no Arabic or Russian equivalent; the
 *      EU appears only where the approved text places a sub-processor there (PostHog, Sentry, Amazon
 *      Bedrock), never next to Encore or the academy's own data. The one AI sentence of the website
 *      (`AI_PROCESSING.en.where`, ACA-2817), which v1.0.3 quotes word for word (ACA-3058), names
 *      "the European Union" as where AI requests are processed, not where data is hosted: it is the
 *      only "European Union" a page may hold;
 *   3. terms, privacy and DPA read line for line as `apps/academorix/docs/src/internal/policies/legal/v1.0.5/<slug>.<en|ar>.md`, the
 *      current version (Russian and the twelve other languages: the English `.md`), whose
 *      SHA256SUMS and generated modules are current (`packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs --check`); the
 *      drafts (cookies, delete-account, child safety) and the /legal index are exactly the repo
 *      snapshot drafted by the language's dictionary; no page serves a sentence of v1.0 that
 *      v1.0.1 replaced (ACA-2547);
 *   4. English names the company by its registered name, "Figentra Technologies FZ-LLC"
 *      (`COMPANY_NAME`; owner, 28 Nov 2026, ACA-2547).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import { COMPANY_FORMS, COMPANY_NAME, UNREGISTERED_NAME } from "../company-name-rule.mjs";
import { docLines, md, mdContents, mdLines, toc } from "../legal-v1-lines.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The dictionaries are read from `public/i18n/` relative to the working directory, as under `next start`.
process.chdir(WEB);
// Sanity ON: the loader takes its dataset path, so a legal read would reach the stub below.
delete process.env.SANITY_DISABLED;

/** `@/src/functions/sanity/fetch.function` → a stub that hands every read to `globalThis.__legalPinSanity`. */
const FETCH_STUB =
  "data:text/javascript," +
  encodeURIComponent("export const sanityFetch = (o) => globalThis.__legalPinSanity(o);");
registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "@/src/functions/sanity/fetch.function")
      return { url: FETCH_STUB, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const p = resolve(WEB, specifier.slice(2));
      for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`])
        if (existsSync(c) && statSync(c).isFile()) return next(pathToFileURL(c).href, ctx);
    }
    // `next/headers` and friends: the package's own CommonJS entry files.
    if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, ctx);
    return next(specifier, ctx);
  },
});
// The website endpoints (catalogue, status) answer nothing: their overlays leave a document as it is.
globalThis.fetch = async () => {
  throw new TypeError("fetch failed: no network in this test");
};

const C = "../../src/constants/marketing/content";
const { getAll, getPage } = await import(`${C}/index.ts`);
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { isPinned, LEGAL_INDEX_SLUG } = await import(`${C}/legal-pin.constant.ts`);
const { dictionaryFor, translate } = await import(`${C}/translate.constant.ts`);
const { AI_PROCESSING } = await import(`${C}/ai-processing.constant.ts`);
/** The one AI sentence (ACA-2817) as the legal text quotes it, without its full stop (ACA-3058). */
const AI_WHERE = AI_PROCESSING.en.where.replace(/\.$/, "");
const { toDictionary } = await import(`${C}/dictionaries.constant.ts`);
const { LOCALES } = await import("../../src/functions/i18n/locale.function.ts");
const { render, OUT_EN, OUT_AR, SLUGS, CURRENT } =
  await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs");

/* ------------------------------------------------------------------- the stale Sanity stub */

/**
 * A company form the site must not serve: the unregistered name (ACA-2547), built by the rule so
 * this file itself never spells it.
 */
const FORMER = UNREGISTERED_NAME;
/** The hosting sentence the dataset's DPA, privacy policy and terms still carry, per language. */
const STALE_HOSTING = {
  en: "Customer Personal Data is hosted in the European Union (Encore Cloud, Ireland region).",
  ar: "تُستضاف البيانات الشخصية للعميل في الاتحاد الأوروبي (Encore Cloud، منطقة أيرلندا).",
  ru: "Персональные данные Клиента размещаются в Европейском союзе (Encore Cloud, регион Ирландия).",
};

/** The snapshot document as the stale dataset has it: a former company form and an EU host. */
function staleCopy(doc, language) {
  const json = JSON.stringify(doc).replaceAll(COMPANY_NAME, FORMER);
  const copy = { ...JSON.parse(json), language };
  const hero = copy.sections?.find((s) => s._type === "hero");
  if (hero) hero.body = `${hero.body ?? ""} ${STALE_HOSTING[language] ?? STALE_HOSTING.en}`;
  return copy;
}

/** Every read the loader sent to Sanity: `{ type, slug?, language }`. */
const calls = [];
globalThis.__legalPinSanity = async ({ params }) => {
  calls.push({ ...params });
  const docs = LOCAL_DOCS[params.type] ?? [];
  const answer = (d) => (isPinned(d._type, d.slug) ? staleCopy(d, params.language) : d);
  if (params.slug !== undefined) {
    const doc = docs.find((d) => d.slug === params.slug);
    return { doc: doc ? answer(doc) : null, count: docs.length, langCount: docs.length };
  }
  return { docs: docs.map(answer), count: docs.length };
};

/* ------------------------------------------------------------------------ what is checked */

const LEGAL_SLUGS = LOCAL_DOCS.legal.map((d) => d.slug);
const DRAFT_SLUGS = LEGAL_SLUGS.filter((s) => !SLUGS.includes(s));

/** A dictionary as the loader reads it: `public/i18n/<locale>.json` (Arabic and Russian included). */
const dictionary = (locale) =>
  toDictionary(JSON.parse(readFileSync(resolve(WEB, `public/i18n/${locale}.json`), "utf8")));

/** The repo copy of a document in `locale`: the snapshot, drafted by the language's dictionary. */
const repoCopy = (en, locale) =>
  locale === "en" ? en : translate(en, dictionaryFor(en, dictionary(locale), locale)).value;

/** Every string a page draws, by its path in the document (links are rewritten per language: left out). */
function texts(value, path = "", out = {}) {
  if (typeof value === "string") out[path] = value;
  else if (Array.isArray(value)) value.forEach((v, i) => texts(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value))
      if (k !== "href" && k !== "language") texts(v, path ? `${path}.${k}` : k, out);
  return out;
}

/** Words of the earlier hosting region, in the site's scripts. */
const FORMER_HOST =
  /European Union|\bIreland\b|Irish|أيرلندا|إيرلندا|ايرلندا|Евросоюз|Европейск\S* союз|Ирланди/i;
/** The EU itself: allowed only where the approved text locates a sub-processor there. */
const EU = /\bEU\b|الاتحاد الأوروبي|\bЕС\b/;
const EU_SUBPROCESSOR = /PostHog|Sentry|Bedrock/;
const ACADEMY_HOST = /Encore|Customer Personal Data|Customer Data|Academy data|academy data/;
/**
 * The owner-signed interim EU hosting words of v1.0.5 (3 Dec 2026, FIG-88, ACA-3137) that name the
 * European Union: the location line of the hosting list and the transfers safeguard, English and
 * Arabic, word for word. They are the only other European Union a legal page may hold; reworded,
 * the guard fails again.
 */
const INTERIM_EU = [
  "European Union: Helsinki, Finland (Hetzner Online GmbH) — Active (temporary).",
  "Italy is in the European Union, which has its own law protecting personal data",
  "الاتحاد الأوروبي: هلسنكي، فنلندا (Hetzner Online GmbH) — نشِط (مؤقتاً).",
  "إيطاليا دولة في الاتحاد الأوروبي الذي له قانونه الخاص بحماية البيانات الشخصية",
];
const withoutSigned = (s) =>
  INTERIM_EU.reduce((t, phrase) => t.replaceAll(phrase, ""), s.replaceAll(AI_WHERE, ""));

function assertClean(doc, where) {
  for (const [path, raw] of Object.entries(texts(doc))) {
    const at = `${where} ${path}: "${raw.slice(0, 120)}"`;
    assert.doesNotMatch(raw, COMPANY_FORMS, `a former company form or licence detail at ${at}`);
    const s = withoutSigned(raw);
    assert.doesNotMatch(s, FORMER_HOST, `the former hosting region at ${at}`);
    if (EU.test(s)) {
      assert.match(s, EU_SUBPROCESSOR, `the EU, not as a sub-processor's location, at ${at}`);
      assert.doesNotMatch(s, ACADEMY_HOST, `the EU next to the academy's data host at ${at}`);
    }
  }
}

/** Every legal page and the /legal index, as the site serves them, per language (read once). */
const SERVED = {};
for (const locale of LOCALES) {
  const pages = {};
  for (const slug of LEGAL_SLUGS) pages[slug] = await getPage("legal", slug, locale);
  SERVED[locale] = {
    pages,
    list: await getAll("legal", locale),
    index: await getPage("page", LEGAL_INDEX_SLUG, locale),
    indexInList: (await getAll("page", locale)).find((d) => d.slug === LEGAL_INDEX_SLUG),
  };
}

/* ------------------------------------------------------------------------------- the tests */

test("the loader never asks Sanity for a legal document or the /legal index", () => {
  const legal = calls.filter((c) => c.type === "legal");
  assert.deepEqual(legal, [], "a `legal` read reached Sanity");
  const index = calls.filter((c) => c.type === "page" && c.slug === LEGAL_INDEX_SLUG);
  assert.deepEqual(index, [], "a /legal index read reached Sanity");
  // Sanity was on: the page lists were read from it (so the swap of the /legal index is exercised).
  assert.ok(
    calls.some((c) => c.type === "page" && c.slug === undefined),
    "Sanity was never read: the test did not exercise the dataset path",
  );
});

test("the pinned set is the legal type and the /legal index, nothing else", () => {
  assert.equal(isPinned("legal"), true);
  for (const slug of LEGAL_SLUGS) assert.equal(isPinned("legal", slug), true, slug);
  assert.equal(isPinned("page", LEGAL_INDEX_SLUG), true);
  for (const [type, slug] of [
    ["page", "home"],
    ["page", "pricing"],
    ["resource", "x"],
  ])
    assert.equal(isPinned(type, slug), false, `${type}/${slug}`);
});

test("the stub answers stale legal text, so a leak would show", () => {
  const stale = staleCopy(
    LOCAL_DOCS.legal.find((d) => d.slug === "dpa"),
    "en",
  );
  assert.match(JSON.stringify(stale), COMPANY_FORMS);
  assert.match(JSON.stringify(stale), FORMER_HOST);
});

/**
 * Every sentence of v1.0 (English and Arabic) that v1.0.1 no longer holds: the ones that named the
 * company by its unregistered name. Once v1.0.1, or a later version, is current, no page in any
 * language serves one (v1.0.2 changed the Terms' trial clause only, v1.0.3 the AI route and v1.0.4
 * the brand's script in the Arabic privacy notice and DPA, so they hold none either).
 */
function strings(out) {
  const all = new Set();
  const walk = (v) => {
    if (typeof v === "string") all.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(out.docs);
  for (const [e, a] of out.strings) {
    all.add(e);
    all.add(a);
  }
  return all;
}
const NOW = strings(render("1.0.1"));
const V10_ONLY = [...strings(render("1.0"))].filter((s) => !NOW.has(s));

test("no page serves the v1.0 text once v1.0.1 or a later version is current (ACA-2547)", () => {
  assert.equal(CURRENT, "1.0.5");
  // v1.0 named the company in the summaries, short versions, about, VAT and contact clauses.
  assert.ok(V10_ONLY.length >= 10, `${V10_ONLY.length} v1.0 sentences`);
  for (const s of V10_ONLY) assert.ok(s.includes(FORMER), `v1.0 differs only by the name: ${s}`);
  for (const locale of LOCALES) {
    const { pages, list, index, indexInList } = SERVED[locale];
    const served = [...Object.values(pages), ...list, index, indexInList];
    for (const doc of served) {
      const text = Object.values(texts(doc));
      for (const s of V10_ONLY)
        assert.equal(
          text.some((t) => t.includes(s)),
          false,
          `/${locale}: ${doc?.slug} serves v1.0: ${s.slice(0, 80)}`,
        );
    }
  }
});

test("the one AI sentence (ACA-2817) is the only European Union a page may hold", () => {
  assert.ok(AI_WHERE.includes("the European Union"));
  assert.doesNotMatch(`x ${AI_WHERE}: y`.replaceAll(AI_WHERE, ""), FORMER_HOST);
  // Anything else still fails: hosting in the European Union, or the sentence reworded.
  for (const bad of [
    "Academy data is hosted in the European Union.",
    "Academorix AI requests are processed in the European Union.",
  ])
    assert.match(bad.replaceAll(AI_WHERE, ""), FORMER_HOST, bad);
});

test("the signed interim EU words are the only other European Union, and only word for word (ACA-3137)", () => {
  assert.doesNotMatch(withoutSigned(`a ${INTERIM_EU[0]} b ${INTERIM_EU[1]} c`), FORMER_HOST);
  for (const bad of [
    "European Union: Helsinki, Finland (AWS region eu-south-1) — Active.",
    "Academy data is hosted in the European Union, for good.",
    "Italy is in the European Union.",
  ])
    assert.match(withoutSigned(bad), FORMER_HOST, bad);
});

test("the v1.0.5 sources match SHA256SUMS and the generated modules are current", () => {
  const out = render();
  for (const f of [OUT_EN, OUT_AR])
    assert.equal(
      readFileSync(f, "utf8"),
      out[f],
      "stale: run node packages/academorix/cli/bin/academorix.mjs gen legal",
    );
});

for (const locale of LOCALES)
  test(`${locale}: every legal page and the /legal index are the repo copy, with no stale words`, () => {
    const { pages, list, index, indexInList } = SERVED[locale];
    assert.deepEqual(
      list.map((d) => d.slug),
      LEGAL_SLUGS,
      "the legal list is the repo's documents",
    );
    for (const slug of LEGAL_SLUGS) {
      const doc = pages[slug];
      const where = `/${locale}/legal/${slug}`;
      assert.ok(doc, `${where}: not served`);
      assertClean(doc, where);
      const en = LOCAL_DOCS.legal.find((d) => d.slug === slug);
      assert.deepEqual(texts(doc), texts(repoCopy(en, locale)), `${where}: not the repo copy`);
      assert.deepEqual(
        texts(list.find((d) => d.slug === slug)),
        texts(doc),
        `${where}: the list differs`,
      );
      if (SLUGS.includes(slug)) {
        // Arabic is the approved Arabic; every other language shows the approved English.
        const lang = locale === "ar" ? "ar" : "en";
        assert.deepEqual(
          docLines(doc),
          mdLines(md(slug, lang)),
          `${where}: not ${slug}.${lang}.md`,
        );
        assert.deepEqual(toc(doc), mdContents(md(slug, lang)), `${where}: contents list`);
        if (locale === "en") assert.ok(docLines(doc).join("\n").includes(COMPANY_NAME), where);
      }
    }
    for (const [where, doc] of [
      [`/${locale}/legal`, index],
      [`/${locale}/legal (in the page list)`, indexInList],
    ]) {
      assert.ok(doc, `${where}: not served`);
      assertClean(doc, where);
      const en = LOCAL_DOCS.page.find((d) => d.slug === LEGAL_INDEX_SLUG);
      assert.deepEqual(texts(doc), texts(repoCopy(en, locale)), `${where}: not the repo copy`);
    }
  });

test("the drafts outside the versioned legal text are covered too", () => {
  assert.deepEqual(DRAFT_SLUGS, ["cookies", "delete-account", "child-safety"]);
  assert.deepEqual(SLUGS, ["terms", "privacy", "dpa"]);
  assert.equal(LOCALES.length, 15);
});
