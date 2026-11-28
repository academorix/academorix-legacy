/**
 * Guardrail (ACA-2543, CTO ruling 28 Nov 2026): the website says where academy data lives in the
 * words of the legal texts, from one source, and never says "hosting region".
 *
 * Legal text v2.2 (owner-approved 27 Nov 2026): academy data is stored in Qatar (Doha); some AI and
 * video processing runs in the EU or the US, with consent. Those words are `DATA_LOCATION`
 * (`@academorix/domain/company-facts`), in English, Arabic and Russian; every page builds its
 * sentence from them. Held here:
 *
 *   1. no served string says "hosting region" (nor "hosting regions", "primary hosting region"):
 *      every snapshot document, the navigation, the site settings and the safety page set, in
 *      English and drafted into Arabic and Russian by their dictionaries;
 *   2. no dictionary entry says it, used or not: the Arabic and Russian dictionaries and every
 *      language file the site serves (`public/i18n`, the twelve on-demand languages included);
 *   3. no other served source says it: the landing's routes and components, the marketing modules
 *      outside the snapshot (product bar, share pictures, llms.txt), the academy websites
 *      (`apps/sites`), the console, the mobile app, the i18n catalogues, the assistant's help
 *      corpora and the academy-site seed content;
 *   4. the sentences match the single source: the snapshot types no place of its own, the trust,
 *      data-residency and AI pages carry the long form and the consented-processing clause, every
 *      Arabic and Russian translation of a sentence built from the source carries the source's
 *      words in that language, and the academy-site privacy notice says the same place;
 *   5. the guard fails on each form of the term, planted in a document, a dictionary and a file.
 *
 * Legal text is not marketing copy: the terms, privacy notice and DPA are the owner-approved
 * `docs/legal/v1.0/*.md`, served verbatim from the repository and changed only by a new approved
 * legal version (`legal-v1.test.mjs`, `legal-pages-pinned.test.mjs`). So `legal` documents, and the
 * dictionary entries that translate their sentences, are outside this guard by type; nothing else
 * is, and there is no list of allowed strings.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(WEB, "../..");
const C = "../lib/marketing/content";
const { DATA_LOCATION } = await import("@academorix/domain/company-facts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { SAFETY_PAGES, SAFETY_HOME_SECTION } = await import(`${C}/docs/safety.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/* --------------------------------------------------------------------------------- the term */

// Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them.
const bare = (s) => s.replace(/[ً-ْٰ]/g, "");

/** "hosting region" in English, Arabic and Russian, in every form the site has used. */
const TERMS = [
  /\bhosting[\s-]+regions?\b/i,
  /(?:منطق[ةه]|مناطق)\s+(?:ال)?استضاف[ةه]/,
  /регион\p{L}*\s+(?:размещения|хостинга)|хостинг-регион/iu,
];

/** The form of the term a text holds, or null. */
export const termIn = (text) => {
  for (const re of TERMS) {
    const m = bare(text).match(re);
    if (m) return m[0];
  }
  return null;
};

function walk(value, path, visit) {
  if (typeof value === "string") return visit(value, path);
  if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${i}]`, visit));
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k, visit);
}

/** Every string of a value. */
const stringsOf = (value) => {
  const out = [];
  walk(value, "", (s) => out.push(s));
  return out;
};

const isLegal = (doc) => doc._type === "legal";

/** The served marketing documents: `[id, doc]`, legal text aside (see the header). */
const served = () => [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .filter((d) => !isLegal(d))
    .map((d) => [`${d._type}-${d.slug}`, d]),
  ["navigation", LOCAL_NAVIGATION],
  ["siteSettings", LOCAL_SITE_SETTINGS],
  ...SAFETY_PAGES.map((d) => [`safety:${d._type}-${d.slug}`, d]),
  ["safety:home-section", SAFETY_HOME_SECTION],
];

/** The sentences of the legal documents (English): their translations are legal text too. */
const LEGAL_SENTENCES = new Set(
  Object.values(LOCAL_DOCS)
    .flat()
    .filter(isLegal)
    .flatMap((d) => stringsOf(d)),
);

/** Where served documents say the term: `id path: "form"`. */
export function termsInDocs(docs, dict = null) {
  const found = [];
  for (const [id, doc] of docs) {
    const value = dict ? translate(doc, dict).value : doc;
    walk(value, id, (text, path) => {
      const t = termIn(text);
      if (t) found.push(`${path}: "${t}"`);
    });
  }
  return found;
}

/** Where a dictionary (`{ strings }`) says the term, in a key or a translation. */
export function termsInDictionary(dict, name) {
  const found = [];
  for (const [en, tr] of Object.entries(dict.strings ?? {})) {
    if (LEGAL_SENTENCES.has(en)) continue;
    const t = termIn(en) ?? (typeof tr === "string" ? termIn(tr) : null);
    if (t) found.push(`${name}: "${en.slice(0, 80)}" (${t})`);
  }
  return found;
}

/** Where a source file's text says the term: `file:line: "form"`. */
export function termsInText(text, name) {
  const found = [];
  text.split("\n").forEach((line, i) => {
    const t = termIn(line);
    if (t) found.push(`${name}:${i + 1}: "${t}"`);
  });
  return found;
}

/* -------------------------------------------------------------------- 1. served documents */

const LOCALES = { en: null, ar: AR, ru: RU };

for (const [locale, dict] of Object.entries(LOCALES))
  test(`${locale}: no page, menu, setting or safety page says "hosting region"`, () => {
    const docs = served();
    assert.ok(docs.length > 100, `scanned ${docs.length} documents`);
    assert.deepEqual(termsInDocs(docs, dict), []);
  });

/* --------------------------------------------------------------------------- 2. dictionaries */

const I18N = join(WEB, "public/i18n");

test("no dictionary entry says it, in Arabic, Russian or any served language file", () => {
  const found = [...termsInDictionary(AR, "ar.ts"), ...termsInDictionary(RU, "ru.ts")];
  const files = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.ok(files.length >= 14, `${files.length} language files`);
  for (const f of files)
    found.push(...termsInDictionary(JSON.parse(readFileSync(join(I18N, f), "utf8")), f));
  assert.deepEqual(found, []);
});

/* ------------------------------------------------------------------------ 3. served sources */

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".open-next",
  ".turbo",
  ".expo",
  "dist",
  "build",
  "coverage",
  "src-tauri",
]);
const SOURCE = /\.(ts|tsx|mjs|js|json)$/;
const TEST_FILE = /\.test\.(ts|tsx|mjs|js)$|\.spec\.(ts|tsx)$/;

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

/** What the site and the apps serve outside the snapshot (the snapshot is held above). */
const SERVED_SOURCES = [
  "apps/web/app",
  "apps/web/components",
  "apps/web/lib/marketing/og",
  "apps/web/lib/marketing/product-bar.ts",
  "apps/web/lib/marketing/llms.ts",
  "apps/web/lib/marketing/llms-full.ts",
  "apps/web/lib/marketing/copy.ts",
  "apps/sites/app",
  "apps/sites/components",
  "apps/sites/lib",
  "apps/sites/scripts",
  "apps/console/src",
  "apps/mobile/app",
  "apps/mobile/components",
  "apps/mobile/lib",
  "packages/figentra/i18n/locales",
  "services/insights/assistant/generated",
  "services/lib/seed",
];

test("no route, component, app, catalogue, help corpus or site seed says it", () => {
  const files = SERVED_SOURCES.flatMap((p) => {
    const abs = join(ROOT, p);
    return statSync(abs).isDirectory() ? sourceFiles(abs) : [abs];
  });
  assert.ok(files.length > 2000, `scanned ${files.length} files`);
  const found = files.flatMap((f) => termsInText(readFileSync(f, "utf8"), relative(ROOT, f)));
  assert.deepEqual(found, []);
});

/* ------------------------------------------------------------------- 4. the single source */

const FORMS = ["long", "processing", "label", "short", "outside"];
const CITY = { en: "(Doha)", ar: "(الدوحة)", ru: "(Доха)" };

test("the source states the v2.2 wording, in English, Arabic and Russian", () => {
  const en = DATA_LOCATION.en;
  assert.equal(en.long, "Academy data is stored in Qatar (Doha).");
  assert.equal(
    en.processing,
    "Some AI and video processing runs in the EU or the US, with consent.",
  );
  assert.equal(en.short, `in ${en.place}`);
  assert.equal(en.label, `Stored ${en.short}`);
  assert.equal(en.outside, `outside ${en.country}`);
  for (const [lang, w] of Object.entries(DATA_LOCATION)) {
    for (const f of ["short", "label", "long"]) {
      assert.ok(w[f].includes(CITY[lang]), `${lang}.${f}: the city`);
      assert.ok(w[f].includes(w.country), `${lang}.${f}: the country`);
    }
    assert.ok(w.long.includes(w.short), `${lang}.long holds the short form`);
    assert.ok(w.label.includes(w.short), `${lang}.label holds the short form`);
    assert.ok(w.outside.includes(w.country), `${lang}.outside: the country`);
    for (const v of Object.values(w)) assert.equal(termIn(v), null, `${lang}: ${v}`);
    // no planned region is named as where data lives
    for (const v of Object.values(w)) assert.doesNotMatch(v, /UAE|Emirates|الإمارات|ОАЭ/);
  }
  assert.match(DATA_LOCATION.ar.processing, /الاتحاد الأوروبي/);
  assert.match(DATA_LOCATION.ar.processing, /الولايات المتحدة/);
  assert.match(DATA_LOCATION.ru.processing, /ЕС/);
  assert.match(DATA_LOCATION.ru.processing, /США/);
});

const contentFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? contentFiles(path) : name.endsWith(".ts") ? [path] : [];
  });

test("the snapshot types no place of its own: every data-location sentence reads the source", () => {
  const typed = [];
  const words = Object.values(DATA_LOCATION).flatMap((w) => [w.place, w.short, w.label, w.long]);
  const files = [
    ...contentFiles(join(WEB, "lib/marketing/content")),
    join(WEB, "lib/marketing/product-bar.ts"),
  ];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const w of words) if (src.includes(w)) typed.push(`${relative(WEB, f)}: "${w}"`);
  }
  assert.deepEqual(typed, []);
});

const pageDoc = (slug) => LOCAL_DOCS.page.find((d) => d.slug === slug);

test("the trust, data-residency and AI pages carry the long form and the consented processing", () => {
  const { long, processing } = DATA_LOCATION.en;
  const { short } = DATA_LOCATION.en;
  assert.ok(
    stringsOf(pageDoc("trust")).some((s) => s.includes(short)),
    "trust: the short form",
  );
  const residency = stringsOf(pageDoc("data-residency"));
  assert.ok(
    residency.some((s) => s.startsWith(long)),
    "data-residency: the long form",
  );
  assert.ok(
    residency.some((s) => s.includes(processing)),
    "data-residency: the processing clause",
  );
  const all = served().flatMap(([, d]) => stringsOf(d));
  assert.ok(
    all.some((s) => s.startsWith(`${long} ${processing}`)),
    "AI page: the long form and the processing clause",
  );
});

for (const [locale, dict] of [
  ["ar", AR],
  ["ru", RU],
])
  test(`${locale}: every translation of a sentence built from the source carries the source's words`, () => {
    const en = DATA_LOCATION.en;
    const w = DATA_LOCATION[locale];
    const wrong = [];
    let built = 0;
    for (const [key, tr] of Object.entries(dict.strings)) {
      if (LEGAL_SENTENCES.has(key)) continue;
      const forms = FORMS.filter((f) => key.includes(en[f]));
      if (forms.length) built++;
      for (const f of forms)
        if (!tr.includes(w[f])) wrong.push(`${f}: "${key.slice(0, 70)}" -> "${tr.slice(0, 70)}"`);
      if (/\bleaves? Qatar\b/.test(key) && !tr.includes(w.country))
        wrong.push(`country: "${key.slice(0, 70)}"`);
    }
    assert.ok(built >= 25, `${built} translated sentences built from the source`);
    assert.deepEqual(wrong, []);
  });

test("the academy websites' privacy notice names the same place", () => {
  for (const file of [
    "services/lib/seed/site-content-elite.ts",
    "apps/sites/scripts/dev-api.mjs",
  ]) {
    const src = readFileSync(join(ROOT, file), "utf8");
    for (const lang of ["en", "ar", "ru"])
      assert.ok(src.includes(DATA_LOCATION[lang].short), `${file}: ${lang} short form`);
  }
});

/* ------------------------------------------------------------------- 5. the guard fails */

test("the guard catches every form of the term, in a document, a dictionary and a file", () => {
  for (const s of [
    "Kept in our hosting region",
    "Primary hosting region: Doha",
    "Hosting regions",
    "the hosting-region switch",
    "تبقى في منطقة الاستضافة لدينا",
    "محفوظة في منطقة استضافة واحدة",
    "داخل منطقةِ الاستضافةِ",
    "остаются в регионе размещения",
    "Регион хостинга",
  ])
    assert.ok(termIn(s), s);
  for (const s of [
    DATA_LOCATION.en.long,
    "Hosted on Google Cloud in Doha, Qatar",
    "web hosting",
    "Riyadh region",
    "استضافة الموقع",
    "регион me-central1",
  ])
    assert.equal(termIn(s), null, s);

  const planted = structuredClone(pageDoc("data-residency"));
  planted.sections[0].plantedNote = "Records stay in our hosting region.";
  assert.equal(termsInDocs([["page-data-residency", planted]]).length, 1);
  // drafted into Arabic, a planted translation is caught too
  const dict = { strings: { "Records stay safe.": "تبقى السجلات في منطقة الاستضافة." }, marks: {} };
  const doc = { _type: "page", slug: "x", line: "Records stay safe." };
  assert.equal(termsInDocs([["page-x", doc]], dict).length, 1);
  assert.equal(termsInDictionary(dict, "planted.json").length, 1);
  assert.equal(termsInDictionary({ strings: { "In our hosting region": "x" } }, "k").length, 1);
  assert.equal(termsInText("a\nconst s = 'kept in one hosting region';\n", "x.ts").length, 1);
});
