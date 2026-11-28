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
 *      and all of `lib`), the academy websites (`apps/sites`), the console, the mobile apps, the
 *      Oversight app, the help centre articles (`apps/docs/content`), the domain package (the
 *      data-region registry's "Data hosted in" note among them), the emails, the i18n catalogues,
 *      the assistant's help corpora and the academy-site seed content; test files aside;
 *   4. the sentences match the single source: the snapshot types no place of its own, the trust,
 *      data-residency and AI pages carry the long form and the consented-processing clause, every
 *      Arabic and Russian translation of a sentence built from the source carries the source's
 *      words in that language, the academy-site privacy notice says the same place, and the
 *      console's and the mobile app's hosting note is the source's processing clause;
 *   5. the guard fails on each form of either, planted in a document, a dictionary, a website
 *      module (`lib`) and a domain module.
 *
 * Legal text is not marketing copy: the terms, privacy notice and DPA are the owner-approved
 * `docs/legal/v1.0/*.md`, served verbatim from the repository and changed only by a new approved
 * legal version (`legal-v1.test.mjs`, `legal-pages-pinned.test.mjs`). So `legal` documents, the
 * dictionary entries that translate their sentences, and those same sentences where a source file
 * holds them (the generated legal modules), are outside this guard by type; nothing else is, and
 * there is no list of allowed strings.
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
const { DATA_REGION_REGISTRY, dataRegionHosting } =
  await import("../../../packages/academorix/domain/src/data-regions.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { SAFETY_PAGES, SAFETY_HOME_SECTION } = await import(`${C}/docs/safety.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/* --------------------------------------------------------------------------------- the term */

// Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them.
const bare = (s) => s.replace(/[ً-ْٰ]/g, "");

/**
 * "hosting region" in English, Arabic and Russian, in every form the site has used; and the
 * announced move of academy data ("we intend to move it to Amazon Web Services in the UAE", "we plan
 * to move them to the UAE", "moving to AWS in the UAE", "ونعتزم نقلها إلى …", "перенос в ОАЭ").
 * A notice before a move "to another region" is a commitment, not a claim, and is not matched.
 */
const TERMS = [
  /\bhosting[\s-]+regions?\b/i,
  /(?:منطق[ةه]|مناطق)\s+(?:ال)?استضاف[ةه]/,
  /регион\p{L}*\s+(?:размещения|хостинга)|хостинг-регион/iu,
  /\b(?:intends?|plans?|planning) to move\b/i,
  /\bmov(?:e|es|ing)\b[^.;"]{0,40}?\bto (?:Amazon Web Services|AWS\b|the UAE\b|the United Arab Emirates)/i,
  /\bplanned (?:move|home for (?:academy )?data)\b/i,
  /(?:نعتزم|نخطط|نخطّط)\s+(?:ل)?نقل/,
  /(?:تنتقل|ننقل|نقل\p{L}*|النقل)\s+(?:\p{L}+\s+){0,2}إلى\s+(?:Amazon Web Services|AWS|الإمارات)/u,
  /планиру\p{L}*\s+(?:\p{L}+\s+){0,2}перен\p{L}*/iu,
  /перен\p{L}*\s+(?:[\p{L}-]+\s+){0,3}в\s+(?:Amazon Web Services|AWS|ОАЭ)/iu,
];

/** The form of the term (or the move claim) a text holds, or null. */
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

/**
 * The legal text wherever it is shown: the legal documents' sentences in English, as drafted into
 * Arabic and Russian, and the dictionary translations of those sentences. A source file that holds
 * one (the generated legal modules) holds legal text, outside this guard by type (see the header).
 */
const LEGAL_TEXTS = new Set([
  ...LEGAL_SENTENCES,
  ...Object.values(LOCAL_DOCS)
    .flat()
    .filter(isLegal)
    .flatMap((d) => [AR, RU].flatMap((dict) => stringsOf(translate(d, dict).value))),
  ...[AR, RU].flatMap((dict) =>
    Object.entries(dict.strings)
      .filter(([en]) => LEGAL_SENTENCES.has(en))
      .map(([, tr]) => tr),
  ),
]);

/** A source line without the legal sentences it quotes (as written, or JSON-escaped). */
function withoutLegal(line, legal) {
  let out = line;
  for (const s of legal) {
    if (s.length < 20) continue;
    for (const form of [s, JSON.stringify(s).slice(1, -1)])
      if (out.includes(form)) out = out.split(form).join("");
  }
  return out;
}

/** Where a source file's text says the term: `file:line: "form"`, legal sentences aside. */
export function termsInText(text, name, legal = LEGAL_TEXTS) {
  const found = [];
  text.split("\n").forEach((line, i) => {
    const t = termIn(line) && termIn(withoutLegal(line, legal));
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
const SOURCE = /\.(ts|tsx|mjs|js|json|mdx)$/;
const TEST_FILE = /\.test\.(ts|tsx|mjs|js)$|\.spec\.(ts|tsx)$/;

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP_DIRS.has(name) || name.startsWith(".")) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

/**
 * Every tree that renders words a person reads, whole (build output and test files aside): the
 * snapshot is held above as documents too, and here as files with everything around it.
 */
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
  "apps/docs/content",
  "packages/academorix/domain/src",
  "packages/academorix/emails/src",
  "packages/figentra/i18n/locales",
  "services/insights/assistant/generated",
  "services/lib/seed",
];

/** The files the scan reads. */
const servedFiles = () => SERVED_SOURCES.flatMap((p) => sourceFiles(join(ROOT, p)));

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
  ])
    assert.ok(scanned.has(f), `${f} is scanned`);
  assert.ok(![...scanned].some((f) => TEST_FILE.test(f)), "no test file is scanned");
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
    ])
      assert.equal(termsInText(plant(file, line), file).length, 1, line);
  });

test("a legal sentence hides only itself: a claim beside it on the same line still fails", () => {
  const legal = [...LEGAL_TEXTS].find((s) => termIn(s));
  assert.ok(legal, "the legal text holds a sentence the guard would match");
  assert.deepEqual(termsInText(`  ${JSON.stringify(legal)},`, "legal.ts"), []);
  assert.equal(
    termsInText(`  ${JSON.stringify(legal)}: "We plan to move them to the UAE.",`, "x.ts").length,
    1,
  );
});
