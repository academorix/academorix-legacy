/**
 * Guardrail (ACA-2543, CTO ruling 28 Nov 2026): the website says where academy data lives in the
 * words of the legal texts, from one source, never says "hosting region", and never announces a move
 * of academy data ("we intend to move it to Amazon Web Services in the UAE", "moving to the UAE").
 *
 * Legal text v2.2 (owner-approved 27 Nov 2026): academy data is stored in Qatar (Doha); some AI and
 * video processing runs in the EU or the US, with consent. Those words are `DATA_LOCATION`
 * (`@academorix/domain/company-facts`), in English, Arabic and Russian; every page builds its
 * sentence from them. Held here:
 *
 *   1. no served string says "hosting region" (nor "hosting regions", "primary hosting region") or
 *      announces a move of academy data (v2.2 stores it in Qatar; other regions are planned, each
 *      with its own sign-off, never a destination academy data is moving to): every snapshot
 *      document, the navigation, the site settings and the safety page set, in English and drafted
 *      into Arabic and Russian by their dictionaries;
 *   2. no dictionary entry says either, used or not: the Arabic and Russian dictionaries and every
 *      language file the site serves (`public/i18n`, the twelve on-demand languages included);
 *   3. no served source file says either: every module of the website (`apps/web` app, components
 *      and all of `lib`), the academy websites (`apps/sites`), the console, the mobile apps and
 *      their store listing (`apps/mobile/store`, `store.config.json`), the Oversight app, the
 *      operator console, the Studio, the customer pitch deck served at pitch.academorix.com
 *      (`apps/pitch`: the slide text and the served pages), the help centre articles
 *      (`apps/docs/content`), the domain package (the data-region registry's "Data hosted in"
 *      note among them), the UI kits (`ui`, `web-ui`), the venue package, the emails, the i18n
 *      catalogues, the assistant's help corpora and the academy-site seed content; test files
 *      aside;
 *   4. the sentences match the single source: the snapshot types no place of its own, the trust,
 *      data-residency and AI pages carry the long form and the consented-processing clause, every
 *      Arabic and Russian translation of a sentence built from the source carries the source's
 *      words in that language, the academy-site privacy notice and the pitch deck say the same
 *      place, and the console's and the mobile app's hosting note is the source's processing
 *      clause;
 *   5. the guard fails on each form of either, planted in a document, a dictionary, a website
 *      module (`lib`), a domain module and the pitch deck; and a v1.0 legal sentence planted
 *      anywhere outside the legal files (the console, the mobile app, a help article, a dictionary
 *      part) fails like any other claim.
 *
 * Legal text is not marketing copy: the terms, privacy notice and DPA are the owner-approved
 * `docs/legal/v1.0/*.md`, served verbatim from the repository and changed only by a new approved
 * legal version (`legal-v1.test.mjs`, `legal-pages-pinned.test.mjs`). So legal text is outside
 * this guard by FILE and TYPE only, never by sentence: `legal` documents, the legal modules
 * (`LEGAL_FILES`: the generated v1.0 modules, the `legal` documents module and the `legal` part of
 * the Arabic and Russian dictionaries) and the entries the dictionaries' `legal` part supplies.
 * The same sentence anywhere else is a claim like any other; there is no list of allowed strings.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(WEB, "../..");
const C = "../lib/marketing/content";
const { DATA_LOCATION } = await import("@academorix/domain/company-facts");
const { DATA_REGION_REGISTRY, dataRegionHosting } =
  await import("../../../packages/academorix/domain/src/data-regions.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { SAFETY_PAGES, SAFETY_HOME_SECTION } = await import(`${C}/docs/safety.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { LEGAL_V1 } = await import(`${C}/docs/legal-v1.generated.ts`);
const { LEGAL_V1_STRINGS: AR_LEGAL_V1 } = await import(`${C}/ar/legal-v1.generated.ts`);

/* --------------------------------------------------------------------------------- the term */

// Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them.
const bare = (s) => s.replace(/[ً-ْٰ]/g, "");
// Markup between words (`نقل مخطّط إلى <bdi>AWS</bdi>` on a served page) never hides a claim.
const untagged = (s) => s.replace(/<[^<>]*>/g, "");

// Where a move of academy data is announced to: the planned UAE region, by any name.
const TO_EN = String.raw`(?:Amazon Web Services|AWS\b|(?:the )?UAE\b|the United Arab Emirates)`;
const TO_AR = String.raw`(?:Amazon Web Services|AWS|(?:دولة\s+)?الإمارات)`;
const TO_RU = String.raw`(?:Amazon Web Services|AWS|ОАЭ|Эмират\p{L}*)`;

/**
 * "hosting region" in English, Arabic and Russian, in every form the site has used; and the
 * announced move of academy data ("we intend to move it to Amazon Web Services in the UAE", "we plan
 * to move them to the UAE", "moving to AWS in the UAE", "a planned move to AWS", "Planned: video
 * kept in the UAE", "ونعتزم نقلها إلى …", "الانتقال إلى الإمارات", "перенос в ОАЭ", "переезд в AWS в
 * ОАЭ запланирован", "миграция в ОАЭ"). A notice before a move "to another region" is a commitment,
 * not a claim, and is not matched; nor is a move that is not of data to the UAE ("move to a
 * dedicated cell later").
 */
const TERMS = [
  /\bhosting[\s-]+regions?\b/i,
  /(?:منطق[ةه]|مناطق)\s+(?:ال)?استضاف[ةه]/,
  /регион\p{L}*\s+(?:размещения|хостинга)|хостинг-регион/iu,
  // English: "we intend / plan to move", a move, migration or relocation to the UAE, "planned move"
  /\b(?:intends?|intending|plans?|planning|planned) to (?:move|migrate|relocate)\b/i,
  new RegExp(
    String.raw`\b(?:mov(?:e|es|ed|ing)|migrat\w*|relocat\w*)\b[^.;"]{0,40}?\bto ${TO_EN}`,
    "i",
  ),
  /\bplanned (?:move|migration|relocation|home for (?:academy )?data)\b/i,
  new RegExp(
    String.raw`\bplanned\b:?\s+[^.;"]{0,30}?\b(?:kept|stored|hosted|held)\s+in\s+${TO_EN}`,
    "i",
  ),
  // Arabic: "we intend / plan to move (migrate)", a move (نقل, انتقال, ترحيل) to the UAE, "planned:
  // kept in the UAE"
  /(?:نعتزم|نخطط)\s+(?:ل)?(?:نقل|ترحيل)/,
  // (Arabic letters only around the stem: a long Latin run, such as an inlined image, stays linear.)
  new RegExp(
    String.raw`\p{Script=Arabic}*(?:نتقل|انتقال|نقل|ترحيل)\p{Script=Arabic}*\s+(?:\p{L}+\s+){0,3}إلى\s+${TO_AR}`,
    "u",
  ),
  new RegExp(
    String.raw`مخط+ط\s*(?:له)?\s*:?\s*[^.؛"]{0,30}?(?:حفظ|تخزين|استضافة)\p{L}*\s+(?:\p{L}+\s+){0,2}(?:داخل|في)\s+${TO_AR}`,
    "u",
  ),
  // Russian: "we plan / intend to move", a move (перенос, переезд, перемещение, миграция) to the UAE,
  // "planned: stored in the UAE"
  /(?:планиру|намерен)\p{L}*\s+(?:\p{L}+\s+){0,2}перен\p{L}*/iu,
  new RegExp(
    String.raw`(?:перен|переезд|переед|переезж|перемещ|перемест|миграц|мигрир)\p{L}*\s+(?:[\p{L}-]+\s+){0,3}в\s+${TO_RU}`,
    "iu",
  ),
  new RegExp(String.raw`план\p{L}*:?\s+[^.;"]{0,30}?(?:хран|размещ)\p{L}*\s+в\s+${TO_RU}`, "iu"),
];

/** The form of the term (or the move claim) a text holds, or null. */
export const termIn = (text) => {
  for (const form of [bare(text), bare(untagged(text))])
    for (const re of TERMS) {
      const m = form.match(re);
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

/**
 * Where a dictionary (`{ strings }`) says the term, in a key or a translation. `legal` is the
 * dictionary's `legal` part (`{ english: translation }`): an entry that part supplies, as it
 * supplies it, is legal text by file; any other entry is scanned, whatever its words.
 */
export function termsInDictionary(dict, name, legal = {}) {
  const found = [];
  for (const [en, tr] of Object.entries(dict.strings ?? {})) {
    if (Object.hasOwn(legal, en) && legal[en] === tr) continue;
    const t = termIn(en) ?? (typeof tr === "string" ? termIn(tr) : null);
    if (t) found.push(`${name}: "${en.slice(0, 80)}" (${t})`);
  }
  return found;
}

/** Where a source file's text says the term: `file:line: "form"`. No sentence is exempt. */
export function termsInText(text, name) {
  const found = [];
  text.split("\n").forEach((line, i) => {
    const t = termIn(line);
    if (t) found.push(`${name}:${i + 1}: "${t}"`);
  });
  return found;
}

/* ------------------------------------------------------------------------ the legal files */

/**
 * The files that hold legal text, outside the guard by file (see the header): the v1.0 modules
 * generated from `docs/legal/v1.0` (English and Arabic), the `legal` documents module, and the
 * `legal` part of the Arabic and Russian dictionaries. Nothing else is skipped.
 */
const LEGAL_FILES = [
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts",
  "apps/web/lib/marketing/content/docs/legal.ts",
  "apps/web/lib/marketing/content/ar/legal.ts",
  "apps/web/lib/marketing/content/ru/legal.ts",
];
const isLegalFile = (rel) => LEGAL_FILES.includes(rel);

const CONTENT = join(WEB, "lib/marketing/content");

/**
 * The parts of a TypeScript dictionary (`ar`, `ru`), by file: every module under its folder that
 * exports `STRINGS`. `[file, part]`, the `legal` part included (callers skip it by file).
 */
async function dictionaryParts(locale) {
  const out = [];
  const walkDir = (dir) =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walkDir(path) : name.endsWith(".ts") ? [path] : [];
    });
  for (const file of walkDir(join(CONTENT, locale))) {
    const mod = await import(file);
    if (mod.STRINGS) out.push([relative(ROOT, file), { strings: mod.STRINGS }]);
  }
  return out;
}

const PARTS = { ar: await dictionaryParts("ar"), ru: await dictionaryParts("ru") };
const DICTS = { ar: AR, ru: RU };
/** A dictionary's `legal` part (its `STRINGS`), by file. */
const legalPart = (locale) =>
  PARTS[locale].find(([f]) => f === `apps/web/lib/marketing/content/${locale}/legal.ts`)[1].strings;
/** A dictionary's parts other than the legal one. */
const marketingParts = (locale) => PARTS[locale].filter(([f]) => !isLegalFile(f));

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

for (const locale of ["ar", "ru"])
  test(`${locale}: the dictionary's parts, by file, are the whole dictionary`, () => {
    const keys = new Set(PARTS[locale].flatMap(([, p]) => Object.keys(p.strings)));
    const missing = Object.keys(DICTS[locale].strings).filter((k) => !keys.has(k));
    assert.ok(PARTS[locale].length >= 20, `${PARTS[locale].length} parts`);
    assert.deepEqual(missing.slice(0, 5), [], "every entry comes from a part file");
    assert.ok(Object.keys(legalPart(locale)).length > 0, "the legal part is found by its file");
  });

test("no dictionary entry says it, in Arabic, Russian or any served language file", () => {
  const found = ["ar", "ru"].flatMap((locale) =>
    marketingParts(locale).flatMap(([file, part]) => termsInDictionary(part, file)),
  );
  const files = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.ok(files.length >= 14, `${files.length} language files`);
  // `ar.json` / `ru.json` are generated from the TypeScript dictionaries (`gen-dictionary-assets`):
  // the entries their `legal` part supplies are legal text by file; the twelve have no legal part.
  const legalOf = { "ar.json": legalPart("ar"), "ru.json": legalPart("ru") };
  for (const f of files)
    found.push(
      ...termsInDictionary(JSON.parse(readFileSync(join(I18N, f), "utf8")), f, legalOf[f]),
    );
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
const SOURCE = /\.(ts|tsx|mjs|js|json|mdx|html)$/;
const TEST_FILE = /\.test\.(ts|tsx|mjs|js)$|\.spec\.(ts|tsx)$/;

/** The files of a tree the scan reads (`source`: which names), legal files aside (by file). */
function sourceFiles(dir, source = SOURCE) {
  if (!statSync(dir).isDirectory()) return [dir];
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path, source);
    if (isLegalFile(relative(ROOT, path))) return [];
    return source.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

/**
 * Every tree that renders words a person reads, whole (build output and test files aside): the
 * snapshot is held above as documents too, and here as files with everything around it. The
 * store listing's Markdown (`apps/mobile/store`) is read too: it is the text the stores show.
 */
const STORE_TEXT = ["apps/mobile/store", "apps/mobile/store.config.json"];
const SERVED_SOURCES = [
  "apps/web/app",
  "apps/web/components",
  "apps/web/lib",
  "apps/sites/app",
  "apps/sites/components",
  "apps/sites/lib",
  "apps/sites/scripts",
  "apps/console/src",
  "apps/mobile/app",
  "apps/mobile/components",
  "apps/mobile/lib",
  "apps/mobile/modules",
  "apps/oversight/src",
  "apps/oversight-mobile/app",
  "apps/oversight-mobile/components",
  "apps/oversight-mobile/lib",
  "apps/operator",
  "apps/studio",
  "apps/pitch",
  "apps/docs/content",
  "packages/academorix/domain/src",
  "packages/academorix/emails/src",
  "packages/academorix/ui",
  "packages/academorix/web-ui",
  "packages/academorix/venue",
  "packages/figentra/i18n/locales",
  "services/insights/assistant/generated",
  "services/lib/seed",
];

/** The files the scan reads. */
const servedFiles = () => [
  ...SERVED_SOURCES.flatMap((p) => sourceFiles(join(ROOT, p))),
  ...STORE_TEXT.flatMap((p) => sourceFiles(join(ROOT, p), /\.(json|md)$/)),
];

test("no website module, app, help article, domain module, catalogue, help corpus or site seed says it", () => {
  const files = servedFiles();
  assert.ok(files.length > 5000, `scanned ${files.length} files`);
  const found = files.flatMap((f) => termsInText(readFileSync(f, "utf8"), relative(ROOT, f)));
  assert.deepEqual(found, []);
});

test("the scan reads the modules a fixed list once missed", () => {
  const scanned = new Set(servedFiles().map((f) => relative(ROOT, f)));
  for (const f of [
    "apps/web/lib/marketing/residency.ts",
    "apps/web/lib/marketing/live-shots/generated/home/data-map.ts",
    "apps/web/lib/marketing/live-frame-words.ts",
    "apps/web/lib/marketing/content/docs/land/trust.ts",
    "packages/academorix/domain/src/data-regions.ts",
    "packages/academorix/domain/src/company-facts.ts",
    "apps/docs/content/docs/privacy-and-data/where-data-is-stored.mdx",
    "apps/pitch/public/index.html",
    "apps/pitch/public/ar/index.html",
    "apps/pitch/public/ru/index.html",
    "apps/pitch/deck/content/academorix-sales.en.json",
    "apps/pitch/deck/content/academorix-sales.ar.json",
    "apps/pitch/deck/content/academorix-sales.ru.json",
    "apps/studio/scripts/seed.ts",
    "apps/mobile/store.config.json",
    "apps/mobile/store/APP-PRIVACY.md",
  ])
    assert.ok(scanned.has(f), `${f} is scanned`);
  for (const root of [
    "apps/operator/src",
    "packages/academorix/ui",
    "packages/academorix/web-ui",
    "packages/academorix/venue",
  ])
    assert.ok(
      [...scanned].some((f) => f.startsWith(`${root}/`)),
      `${root} is scanned`,
    );
  assert.ok(![...scanned].some((f) => TEST_FILE.test(f)), "no test file is scanned");
});

test("legal text is skipped by file only: the legal files, and nothing else", () => {
  const scanned = new Set(servedFiles().map((f) => relative(ROOT, f)));
  for (const f of LEGAL_FILES) {
    assert.ok(existsSync(join(ROOT, f)), `${f} exists`);
    assert.ok(
      SERVED_SOURCES.some((p) => f.startsWith(`${p}/`)),
      `${f} is under a scanned root`,
    );
    assert.ok(!scanned.has(f), `${f} is skipped`);
  }
  // the legal documents module defines `legal` documents only; the parts are the dictionaries' own
  assert.ok(Object.values(LOCAL_DOCS).flat().some(isLegal), "legal documents exist");
  for (const locale of ["ar", "ru"])
    assert.equal(
      PARTS[locale].length - marketingParts(locale).length,
      1,
      `${locale}: one legal part`,
    );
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

for (const locale of ["ar", "ru"])
  test(`${locale}: every translation of a sentence built from the source carries the source's words`, () => {
    const en = DATA_LOCATION.en;
    const w = DATA_LOCATION[locale];
    const wrong = [];
    let built = 0;
    const entries = marketingParts(locale).flatMap(([, part]) => Object.entries(part.strings));
    for (const [key, tr] of entries) {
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

const PITCH = {
  en: ["apps/pitch/deck/content/academorix-sales.en.json", "apps/pitch/public/index.html"],
  ar: ["apps/pitch/deck/content/academorix-sales.ar.json", "apps/pitch/public/ar/index.html"],
  ru: ["apps/pitch/deck/content/academorix-sales.ru.json", "apps/pitch/public/ru/index.html"],
};

test("the pitch deck says where data lives in the source's words, in every language", () => {
  for (const [lang, files] of Object.entries(PITCH)) {
    const { long, processing, short } = DATA_LOCATION[lang];
    const [json, html] = files.map((f) => readFileSync(join(ROOT, f), "utf8"));
    const where = JSON.parse(json).slides.find((s) => s.id === "where-we-are");
    assert.ok(
      where.items.some((i) => i.detail.startsWith(`${long} ${processing}`)),
      `${lang}: the deck's "where we are" carries the long form and the processing clause`,
    );
    assert.ok(html.includes(`${long} ${processing}`), `${lang}: the served page says the same`);
    assert.ok(
      html.split(short).length - 1 >= 2,
      `${lang}: the video slide names the same place as "where we are"`,
    );
  }
});

test("the console's and the mobile app's hosting note is the source's processing clause", () => {
  const hosted = DATA_REGION_REGISTRY.filter((r) => r.hosting);
  assert.ok(hosted.length >= 1, "a region with hosting text");
  for (const region of hosted)
    for (const lang of ["en", "ar", "ru"]) {
      const { note } = dataRegionHosting(region, lang);
      assert.equal(note, DATA_LOCATION[lang].processing, `${region.id} ${lang}`);
      assert.equal(termIn(note), null, `${region.id} ${lang}: ${note}`);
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

test("the guard catches every form of an announced move, and leaves the notice commitment alone", () => {
  for (const s of [
    "We intend to move it to Amazon Web Services in the United Arab Emirates (me-central-1) {{opensOn:uae}}.",
    "We plan to move them to the UAE {{opensOn:uae}} and will tell academies.",
    "Personal data is hosted in Doha, moving to the UAE {{opensOn:uae}}.",
    "Google Cloud today; moving to AWS in the UAE",
    "with a planned move to the UAE",
    "our planned home for academy data, opening {{opensOn:uae}}",
    "ونعتزم نقلها إلى Amazon Web Services في الإمارات العربية المتحدة",
    "وتنتقل إلى الإمارات {{opensOn:uae}}",
    "والنقل إلى AWS في الإمارات",
    "Мы планируем перенести их в Amazon Web Services в ОАЭ",
    "перенос в ОАЭ {{opensOn:uae}}",
  ])
    assert.ok(termIn(s), s);
});

/** Each widened form of an announced move: every one must fail, one fixture per form. */
const MOVE_FORMS = {
  en: [
    // the pitch deck's sentence, verbatim
    "Data is hosted on Google Cloud in Doha, Qatar, with a planned move to AWS in the UAE.",
    "Academy data will migrate to AWS in the UAE next year.",
    "We are migrating academy data to the United Arab Emirates.",
    "a planned migration of academy data",
    "a planned relocation of the database",
    "Records are relocating to Amazon Web Services soon.",
    "The data moved to UAE servers is safe.",
    "We intend to migrate academy data.",
    "We are planning to relocate the database.",
    "Planned: video kept in the UAE",
    "Planned — recordings stored in the United Arab Emirates",
  ],
  ar: [
    // the pitch deck's sentence, verbatim, and as served (markup between the words)
    "البيانات مستضافة حاليًا على Google Cloud في الدوحة، قطر، مع نقل مخطّط إلى AWS في الإمارات",
    "مع نقل مخطّط إلى <bdi>AWS</bdi> في الإمارات",
    "الانتقال إلى AWS في الإمارات",
    "سننتقل إلى دولة الإمارات العام المقبل",
    "انتقال البيانات إلى Amazon Web Services",
    "ترحيل بيانات الأكاديمية إلى الإمارات",
    "نخطط لترحيل البيانات",
    "مخطّط له: حفظ الفيديو داخل الإمارات",
    "مخطط: تخزين التسجيلات في الإمارات",
  ],
  ru: [
    // the pitch deck's sentence, verbatim
    "Данные хранятся в Google Cloud в Дохе (Катар), переезд в AWS в ОАЭ запланирован",
    "переезд в AWS в ОАЭ",
    "запланирован переезд данных академии в ОАЭ",
    "Мы переедем в ОАЭ в следующем году.",
    "Мы переезжаем в AWS.",
    "перемещение данных в ОАЭ",
    "Мы переместим данные в Amazon Web Services.",
    "миграция в AWS в ОАЭ",
    "Данные мигрируют в ОАЭ.",
    "Мы намерены перенести данные в новый дата-центр.",
    "План: видео хранится в ОАЭ",
    "Планируется: записи размещаются в ОАЭ",
  ],
};

for (const [lang, forms] of Object.entries(MOVE_FORMS))
  test(`${lang}: every widened form of an announced move fails, as text and in a file`, () => {
    for (const s of forms) {
      assert.ok(termIn(s), s);
      assert.equal(termsInText(`export const S = ${JSON.stringify(s)};`, "x.ts").length, 1, s);
    }
  });

test("a move that is not of academy data to the UAE, and the notice commitment, are not claims", () => {
  for (const s of [
    "يمكنك الانتقال إلى خلية مخصصة لاحقًا، ونخطّط الانتقال معك.",
    "انتقل إلى الإعدادات",
    "Переезд в новый зал запланирован на май.",
    "Перенос занятия в другой зал",
    "Мы переезжаем в новый офис.",
    "The session moved to Hall B.",
    "Planned: a second pitch in Doha",
    "UAE (planned): opens when signed off",
    "ОАЭ — планируется",
  ])
    assert.equal(termIn(s), null, s);
  for (const s of [
    "We give academies at least 14 days' written notice before we move their data to another region.",
    "A customer's data moves to another region only after at least 14 days' written notice.",
    "No money moves until someone marks it paid out.",
    "The athlete moves to the next stage.",
    "Records, people, files and backups are hosted here. To move an academy, contact support.",
    "نُقدّم لكل أكاديمية إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بياناتها إلى منطقة أخرى.",
    "لنقل أكاديمية، تواصل مع الدعم.",
    "Чтобы перенести академию, обратитесь в поддержку.",
    "Мы письменно уведомляем академии не менее чем за 14 дней до переноса их данных в другой регион.",
    DATA_LOCATION.en.processing,
    DATA_LOCATION.ar.processing,
    DATA_LOCATION.ru.processing,
  ])
    assert.equal(termIn(s), null, s);
});

const plant = (file, line) => {
  const text = readFileSync(join(ROOT, file), "utf8");
  assert.deepEqual(termsInText(text, file), [], `${file} is clean before planting`);
  return `${text}\n${line}\n`;
};

for (const file of [
  "apps/web/lib/marketing/residency.ts",
  "packages/academorix/domain/src/data-regions.ts",
  "apps/pitch/deck/content/academorix-sales.ru.json",
  "apps/pitch/public/ar/index.html",
])
  test(`a claim planted in ${file} fails the scan`, () => {
    assert.ok(
      servedFiles().some((f) => relative(ROOT, f) === file),
      `${file} is scanned`,
    );
    for (const line of [
      'export const NOTE = "Kept in our hosting region.";',
      'export const NOTE = "We intend to move it to Amazon Web Services in the UAE.";',
      'export const NOTE = "ونعتزم نقلها إلى الإمارات.";',
      'export const NOTE = "Мы планируем перенести их в ОАЭ.";',
      '"detail": "переезд в AWS в ОАЭ запланирован"',
      "<p>مع نقل مخطّط إلى <bdi>AWS</bdi> في الإمارات</p>",
    ])
      assert.equal(termsInText(plant(file, line), file).length, 1, line);
  });

/* The approved v1.0 legal text holds a move sentence the guard matches, in English and Arabic. */
const LEGAL_EN = stringsOf(LEGAL_V1).find((s) => termIn(s));
const LEGAL_AR = Object.values(AR_LEGAL_V1).find((s) => termIn(s));

test("the v1.0 legal text holds a sentence the guard would match (the plants below use it)", () => {
  assert.ok(LEGAL_EN, "an English v1.0 sentence");
  assert.ok(LEGAL_AR, "an Arabic v1.0 sentence");
});

for (const [file, wrap] of [
  [
    "apps/console/src/components/platform/data-region.tsx",
    (s) => `const NOTE = ${JSON.stringify(s)};`,
  ],
  ["apps/console/src/main.tsx", (s) => `// ${s}`],
  ["apps/mobile/app/settings.tsx", (s) => `const NOTE = ${JSON.stringify(s)};`],
  ["apps/mobile/app/_layout.tsx", (s) => `<Text>${s}</Text>`],
  ["apps/docs/content/docs/privacy-and-data/where-data-is-stored.mdx", (s) => s],
  ["apps/docs/content/docs/privacy-and-data/where-data-is-stored.ar.mdx", (s) => s],
  ["apps/web/lib/marketing/content/docs/land/trust.ts", (s) => `  note: ${JSON.stringify(s)},`],
])
  test(`a v1.0 legal sentence planted in ${file} fails the scan (legal text is skipped by file only)`, () => {
    assert.ok(
      servedFiles().some((f) => relative(ROOT, f) === file),
      `${file} is scanned`,
    );
    for (const sentence of [LEGAL_EN, LEGAL_AR])
      assert.equal(termsInText(plant(file, wrap(sentence)), file).length, 1, sentence);
  });

test("a v1.0 legal entry planted in a dictionary part other than the legal one fails the scan", () => {
  const en = Object.keys(AR_LEGAL_V1).find((k) => termIn(k) || termIn(AR_LEGAL_V1[k]));
  assert.ok(en, "a v1.0 dictionary entry the guard would match");
  for (const locale of ["ar", "ru"]) {
    const [file, part] = marketingParts(locale).find(([f]) => f.endsWith(`/${locale}/site.ts`));
    assert.deepEqual(termsInDictionary(part, file), [], `${file} is clean before planting`);
    const planted = { strings: { ...part.strings, [en]: AR_LEGAL_V1[en] } };
    assert.equal(termsInDictionary(planted, file).length, 1, `${file}: the planted entry`);
  }
  // in a served language file: an entry the legal part does not supply, as supplied, is scanned
  const legal = legalPart("ar");
  assert.equal(termsInDictionary({ strings: { [en]: legal[en] } }, "ar.json", legal).length, 0);
  assert.equal(
    termsInDictionary({ strings: { [en]: `${legal[en]} ` } }, "ar.json", legal).length,
    1,
    "a changed translation of a legal key is not the legal part's entry",
  );
  assert.equal(termsInDictionary({ strings: { [en]: legal[en] } }, "de.json").length, 1);
});
