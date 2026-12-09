/**
 * Guardrail (ACA-2543, CTO ruling 28 Nov 2026): the website says where academy data lives in the
 * words of the legal texts, from one source, never says "hosting region", and never announces a move
 * of academy data ("we intend to move it to Amazon Web Services in the UAE", "moving to the UAE").
 *
 * Legal text v1.0.5 (the owner-signed interim EU hosting, 3 Dec 2026, FIG-88, ACA-3137): academy
 * data is stored in Finland (Helsinki), for now, and returns to the Gulf when service there resumes;
 * some AI and video processing runs in the EU or the US, with consent (v2.2, owner-approved 27 Nov
 * 2026, said Qatar, Doha). Those words are `DATA_LOCATION`
 * (`@academorix/domain/company-facts`), in English, Arabic and Russian; every page builds its
 * sentence from them. Held here:
 *
 *   1. no served string says "hosting region" (nor "hosting regions", "primary hosting region") or
 *      announces a move of academy data (v2.2 stores it in Qatar; other regions are planned, each
 *      with its own sign-off, never a destination academy data is moving to), and none names the
 *      UAE as a planned or opening place (CTO ruling 28 Nov 2026, ACA-2543 22c: "a planned AWS
 *      region in the UAE", "UAE (me-central-1), planned", "opens after its sign-off", a
 *      `{{opensOn:uae}}` token): every snapshot document, the navigation and the site settings, in
 *      English and drafted into Arabic and Russian by their dictionaries. The forms are held in all
 *      fifteen languages: English, Arabic and Russian, and the twelve on-demand languages' words
 *      for "hosting region" and for a planned move to the UAE;
 *   2. no dictionary entry says either, used or not: the Arabic and Russian dictionaries and every
 *      language file the site serves (`public/i18n`, the twelve on-demand languages included);
 *   3. no served source file says either: every module of the website (`apps/academorix/landing` app, components
 *      and all of `lib`), the academy websites (`apps/sites/sites`), the console, the mobile apps and
 *      their store listing (`apps/academorix/mobile/src/content/store`, `store.config.json`), the Oversight app, the
 *      operator console, the Studio, the customer pitch deck served at pitch.academorix.com
 *      (`apps/academorix/pitch`: the slide text and the served pages), the help centre articles
 *      (`apps/academorix/docs/src/content`), the domain package (the data-region registry's "Data hosted in"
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
 *      part) fails like any other claim;
 *   6. the UAE is where an academy operates, never where its data is stored (CTO ruling 28 Nov,
 *      ACA-2543 r4 b: no re-key, no migration): no user-facing string pairs "UAE" / "United Arab
 *      Emirates" (Arabic "الإمارات", Russian "ОАЭ" / "Эмираты") with stored, hosted, servers or a
 *      data location, in either order, unless the same string names the hosting country (the
 *      hosting text: "Academy region: United Arab Emirates · data stored in Finland, for now"; Qatar
 *      before 3 Dec 2026). Read: every served
 *      document (and its Arabic and Russian drafts), every dictionary entry and language file,
 *      every app catalogue (`packages/figentra/i18n/assets/lang`, all fifteen languages), the
 *      data-region registry's display words and the region chip and sign-up card they make, the
 *      pitch deck, the help articles, the help corpora, the store listing and every live product
 *      screen as the site draws it. Each form fails as a planted fixture.
 *
 *   7. Qatar and Doha are no longer where academy data is stored (legal v1.0.5, ACA-3137): no
 *      dictionary entry outside the legal part, in English, Arabic or Russian, and no served
 *      language file pairs Qatar or Doha with stored, hosted or kept data, and an English line that
 *      names Italy or Milan is translated with Italy or Milan, never Qatar or Doha (the
 *      organisations page once said "في قطر" for "in Italy"). Each form fails as a planted entry.
 *
 * Legal text is not marketing copy: the terms, privacy notice and DPA are the owner-approved
 * `apps/academorix/docs/src/internal/policies/legal/v1.0/*.md`, served verbatim from the repository and changed only by a new approved
 * legal version (`legal-v1.test.mjs`, `legal-pages-pinned.test.mjs`). So legal text is outside
 * this guard by FILE and TYPE only, never by sentence: `legal` documents, the legal modules
 * (`LEGAL_FILES`: the generated v1.0 modules, the `legal` documents module and the `legal` part of
 * the Arabic and Russian dictionaries) and the entries the dictionaries' `legal` part supplies.
 * The same sentence anywhere else is a claim like any other; there is no list of allowed strings.
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ROOT = resolve(WEB, "../../..");
const C = "../../src/constants/marketing/content";
const { DATA_LOCATION } = await import("@academorix/domain/company-facts");
const { DATA_REGION_REGISTRY, dataRegionHosting } =
  await import("../../../../../packages/academorix/domain/src/core/platform/data-regions.ts");
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { translate } = await import(`${C}/translate.constant.ts`);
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
// The UAE as a place, for the planned / opening forms (not AWS alone: "AWS" names Bedrock too).
const UAE_PLACE_EN = String.raw`(?:\bUAE\b(?!\s+PASS)|United Arab Emirates|\bme-central-1\b)`;
const UAE_AR_PLACE = String.raw`(?:الإمارات(?!ي)|me-central-1)`;

/** "hosting region" in the twelve on-demand languages (Filipino says it in English). */
const ON_DEMAND_HOSTING_REGION = [
  /Hosting-Region/i, // de
  /région d['’]hébergement/i, // fr
  /región de alojamiento/i, // es
  /região de hospedagem/i, // pt-BR
  /barındırma bölge/i, // tr
  /होस्टिंग (?:रीजन|क्षेत्र)/, // hi
  /ہوسٹنگ (?:ریجن|علاق|خطہ)/, // ur
  /হোস্টিং অঞ্চল/, // bn
  /ഹോസ്റ്റി(?:ങ്|ംഗ്) മേഖല/, // ml
  /منطقه[ٔی]?\s*(?:ی\s*)?میزبانی/, // fa
  /托管(?:区域|地区)/, // zh-Hans
];

/**
 * A planned move of data to the UAE in the twelve on-demand languages: the language's "planned"
 * or "move" word within one sentence of its name for the UAE, either order. The words are the
 * narrow ones ("geplant", "Umzug", "prévu", "planificado", "planlanan", "নিযোজিত" …), never a
 * plain "plan" that also names a price plan.
 */
const nearUae = (move, uae, flags = "u") =>
  new RegExp(
    String.raw`(?:${move})[^.;!?؛。\n]{0,60}?(?:${uae})|(?:${uae})[^.;!?؛。\n]{0,60}?(?:${move})`,
    flags,
  );
const ON_DEMAND_UAE_PLAN = [
  // de
  nearUae(
    String.raw`geplant\p{L}*|Umzug|umzieh\p{L}*|verlager\p{L}*|migrier\p{L}*`,
    String.raw`\bVAE\b|Vereinigte\p{L}* Arabische\p{L}* Emirate\p{L}*`,
    "iu",
  ),
  // fr ("EAU" upper case only: "eau" is water)
  nearUae(
    String.raw`[Pp]révu\p{L}*|[Dd]éménag\p{L}*|[Tt]ransfér\p{L}* (?:vers|aux)|[Mm]igr\p{L}* (?:vers|aux)`,
    String.raw`\bEAU\b|Émirats arabes unis`,
  ),
  // es
  nearUae(
    String.raw`previst\p{L}*|planificad\p{L}*|traslad\p{L}*|mudanza|migra\p{L}*`,
    String.raw`\bEAU\b|Emiratos Árabes Unidos`,
    "iu",
  ),
  // pt-BR
  nearUae(
    String.raw`previst\p{L}*|planejad\p{L}*|mudança|transferi\p{L}* para|migra\p{L}*`,
    String.raw`\bEAU\b|Emirados Árabes Unidos`,
    "iu",
  ),
  // tr
  nearUae(
    String.raw`planlan\p{L}*|taşın\p{L}*|taşıma\p{L}*|aktarıl\p{L}*`,
    String.raw`\bBAE\b|Birleşik Arap Emirlikleri\p{L}*`,
    "iu",
  ),
  // fil
  nearUae(String.raw`nakaplano|binabalak|ililipat|lilipat`, String.raw`\bUAE\b(?!\s+PASS)`, "iu"),
  // hi
  nearUae(
    String.raw`नियोजित|योजना बनाई|स्थानांतर\p{M}*\p{L}*|ले जाया|ले जाएँगे|ले जाने`,
    String.raw`यूएई|संयुक्त अरब अमीरात|अमीरात`,
  ),
  // ur
  nearUae(String.raw`منصوبہ بند|منتقل (?:کی|کر|ہو)`, String.raw`یو اے ای|متحدہ عرب امارات|امارات`),
  // bn
  nearUae(
    String.raw`পরিকল্পিত|স্থানান্তর\p{M}*\p{L}*|সরিয়ে নে\p{M}*\p{L}*`,
    String.raw`ইউএই|সংযুক্ত আরব আমিরাত|আমিরাত`,
  ),
  // ml
  nearUae(String.raw`ആസൂത്രണം ചെയ്ത|മാറ്റാൻ|മാറ്റും|മാറ്റുന്നു`, String.raw`യുഎഇ|യുണൈറ്റഡ് അറബ് എമിറേറ്റ്\p{M}*\p{L}*`),
  // fa
  nearUae(
    String.raw`برنامه‌ریزی‌شده|برنامه‌ریزی شده|انتقال داده|منتقل (?:می|خواه)`,
    String.raw`امارات`,
  ),
  // zh-Hans
  nearUae(String.raw`计划中|计划迁|迁移|迁至|迁往|搬迁`, String.raw`阿联酋|阿拉伯联合酋长国`),
];

/**
 * "hosting region" in English, Arabic and Russian, in every form the site has used; and the
 * announced move of academy data ("we intend to move it to Amazon Web Services in the UAE", "we plan
 * to move them to the UAE", "moving to AWS in the UAE", "a planned move to AWS", "Planned: video
 * kept in the UAE", "ونعتزم نقلها إلى …", "الانتقال إلى الإمارات", "перенос в ОАЭ", "переезд в AWS в
 * ОАЭ запланирован", "миграция в ОАЭ"). A notice before a move "to another region", or the signed
 * notice before "a planned move to another location" (legal v1.0.5), is a commitment, not a claim,
 * and is not matched; nor is a move that is not of data to the UAE ("move to a dedicated cell
 * later").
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
  // (the signed notice before "a planned move to another location" is a commitment, not a claim:
  // owner-signed interim EU hosting package, 3 Dec 2026, legal v1.0.5)
  /\bplanned (?:move|migration|relocation)\b(?! to another location\b)|\bplanned home for (?:academy )?data\b/i,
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
  // the UAE as a planned or opening place (CTO ruling 28 Nov 2026, ACA-2543 22c), every language:
  // a UAE rollout token, which turns into a date
  /\{\{\s*opens(?:On)?\s*:\s*uae\s*\}\}/i,
  // English: "a planned AWS region in the UAE", "UAE (me-central-1), planned", me-central-1 opening
  new RegExp(
    String.raw`\bplanned\b[^.;"\n]{0,60}?${UAE_PLACE_EN}|${UAE_PLACE_EN}[^.;"\n]{0,60}?\bplanned\b`,
    "i",
  ),
  new RegExp(
    String.raw`\bme-central-1\b[^.;"\n]{0,60}?\b(?:open(?:s|ing)?|coming|soon|launch\w*)\b|\b(?:open(?:s|ing)?|coming|soon|launch\w*)\b[^.;"\n]{0,60}?\bme-central-1\b`,
    "i",
  ),
  // Arabic: planned (مخطّط) beside the UAE, either order
  new RegExp(
    String.raw`مخط+ط\p{L}*[^.؛"\n]{0,60}?${UAE_AR_PLACE}|${UAE_AR_PLACE}[^.؛"\n]{0,60}?مخط+ط`,
    "u",
  ),
  // Russian: planned (запланирован, планируется) beside the UAE, either order
  new RegExp(
    String.raw`(?:запланирован|планиру)\p{L}*[^.;"\n]{0,60}?${TO_RU}|${TO_RU}[^.;"\n]{0,60}?(?:запланирован|планиру)\p{L}*`,
    "iu",
  ),
  // the twelve on-demand languages: "hosting region" ...
  ...ON_DEMAND_HOSTING_REGION,
  // ... and a planned move of data to the UAE (planned / move words beside the language's UAE)
  ...ON_DEMAND_UAE_PLAN,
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

/**
 * The served marketing documents: `[id, doc]`, legal text aside (see the header). The snapshot is
 * all the site and the seed serve: the earlier safety page set (`docs/safety.ts`) never reached the
 * site and was removed (5866300e0d); `docs/land/safety.ts` and `docs/land/trust.ts` replaced it.
 */
const served = () => [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .filter((d) => !isLegal(d))
    .map((d) => [`${d._type}-${d.slug}`, d]),
  ["navigation", LOCAL_NAVIGATION],
  ["siteSettings", LOCAL_SITE_SETTINGS],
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
 * generated from `apps/academorix/docs/src/internal/policies/legal/v1.0` (English and Arabic), the generated v2.2 module (approved,
 * served only once `legal.version` moves), the `legal` documents module, and the `legal` part of
 * the Arabic and Russian dictionaries. Nothing else is skipped.
 */
const LEGAL_FILES = [
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts",
  "apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts",
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts",
  "apps/academorix/landing/src/constants/marketing/content/docs/legal.constant.ts",
  "apps/academorix/landing/src/constants/marketing/content/ar/legal.constant.ts",
  "apps/academorix/landing/src/constants/marketing/content/ru/legal.constant.ts",
];
const isLegalFile = (rel) => LEGAL_FILES.includes(rel);

const CONTENT = join(WEB, "src", "constants", "marketing", "content");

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
  PARTS[locale].find(
    ([f]) =>
      f === `apps/academorix/landing/src/constants/marketing/content/${locale}/legal.constant.ts`,
  )[1].strings;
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

/**
 * Where a served document draws the UAE as a place to come (CTO ruling 28 Nov 2026, ACA-2543 22c):
 * a map place, pin, region cell or legend entry named for the UAE (`key` "uae…", or a name, short
 * name or title saying UAE / United Arab Emirates) that is a future place (`kind` "future",
 * `status` planned, dated or coming, or a chip that says planned, opens, coming or soon, or holds a
 * rollout token). Its words alone ("United Arab Emirates", "Planned") say nothing the term scan can
 * read; together they draw a planned UAE region. `id path: names`.
 */
export function futureUaePlaces(docs) {
  const found = [];
  const visit = (v, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, `${path}[${i}]`));
    if (!v || typeof v !== "object") return;
    const names = [v.key, v.name, v.short, v.title].filter((x) => typeof x === "string");
    const uae = names.some(
      (n) => /^uae(?:-|$)/i.test(n) || /\b(?:UAE|United Arab Emirates)\b(?!\s+PASS)/.test(n),
    );
    const future =
      v.kind === "future" ||
      ["planned", "dated", "coming"].includes(v.status) ||
      (typeof v.chip === "string" &&
        /\bplanned\b|\bopens?\b|\bcoming\b|\bsoon\b|\{\{\s*opens/i.test(v.chip));
    if (uae && future) found.push(`${path}: ${names.join(" / ")}`);
    for (const [k, x] of Object.entries(v)) visit(x, `${path}.${k}`);
  };
  for (const [id, doc] of docs) visit(doc, id);
  return found;
}

test("no served map, pin, region cell or legend draws the UAE as a place to come", () => {
  assert.deepEqual(futureUaePlaces(served()), []);
});

test("the place guard catches the planned UAE place, pin and cell, and passes the live ones", () => {
  const trust = structuredClone(pageDoc("trust"));
  const residency = trust.sections.find((s) => s._type === "dataResidency");
  residency.map.places.push({
    key: "uae-aws",
    kind: "future",
    name: "United Arab Emirates",
    short: "UAE",
    chip: "Planned",
    happens: "Nothing is stored here yet. It opens after its sign-off.",
  });
  assert.equal(futureUaePlaces([["page-trust", trust]]).length, 1);
  for (const place of [
    { key: "uae", name: "United Arab Emirates", chip: "{{opens:uae}}" },
    { key: "ae", name: "UAE", status: "planned", chip: "Soon" },
    { key: "x", title: "United Arab Emirates", status: "dated" },
    { key: "uae-region", name: "Emirates", chip: "Opens after its sign-off" },
  ])
    assert.equal(futureUaePlaces([["planted", { places: [place] }]]).length, 1, place.key);
  for (const place of [
    { key: "qa", name: "Qatar", chip: "Live", kind: "stored" },
    { key: "ksa", name: "Saudi Arabia", chip: "{{opens:ksa}}", kind: "future" },
    { key: "uae", name: "United Arab Emirates", status: "live" },
    { key: "pass", name: "UAE PASS", chip: "Coming" },
  ])
    assert.deepEqual(futureUaePlaces([["planted", { places: [place] }]]), [], place.key);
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
 * store listing's Markdown (`apps/academorix/mobile/src/content/store`) is read too: it is the text the stores show.
 */
const STORE_TEXT = [
  "apps/academorix/mobile/src/content/store",
  "apps/academorix/mobile/store.config.json",
];
const SERVED_SOURCES = [
  "apps/academorix/landing/src/app",
  "apps/academorix/landing/src",
  "apps/sites/sites/src/app",
  "apps/sites/sites/src",
  "apps/sites/sites/scripts",
  "apps/academorix/console/src",
  "apps/academorix/mobile/src/app",
  "apps/academorix/mobile/src",
  "apps/academorix/mobile/src/build/modules",
  "apps/oversight/oversight/src",
  "apps/oversight/oversight-mobile/src/app",
  "apps/oversight/oversight-mobile/src",
  "apps/academorix/ops",
  "apps/academorix/cms",
  "apps/academorix/pitch",
  "apps/academorix/docs/src/content",
  "packages/academorix/domain/src",
  "packages/academorix/emails/src",
  "packages/platform/ui",
  "packages/platform/web-ui",
  "packages/venue/venue",
  "packages/figentra/i18n/assets/lang",
  "services/academorix/assistant/src/modules/assistant/generated",
  "services/platform/service-kit/seed",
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
    "apps/academorix/landing/src/functions/marketing/residency.function.ts",
    "apps/academorix/landing/src/constants/marketing/live-shots/generated/home/data-map.constant.ts",
    "apps/academorix/landing/src/functions/marketing/live-frame-words.function.ts",
    "apps/academorix/landing/src/constants/marketing/content/docs/land/trust.constant.ts",
    "packages/academorix/domain/src/core/platform/data-regions.ts",
    "packages/academorix/domain/src/core/company-facts.ts",
    "apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored.mdx",
    "apps/academorix/pitch/public/index.html",
    "apps/academorix/pitch/public/ar/index.html",
    "apps/academorix/pitch/public/ru/index.html",
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.en.json",
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.ar.json",
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.ru.json",
    "apps/academorix/cms/scripts/seed.ts",
    "apps/academorix/mobile/store.config.json",
    "apps/academorix/mobile/src/content/store/app-privacy.md",
  ])
    assert.ok(scanned.has(f), `${f} is scanned`);
  for (const root of [
    "apps/academorix/ops/src",
    "packages/platform/ui",
    "packages/platform/web-ui",
    "packages/venue/venue",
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
const CITY = { en: "(Milan)", ar: "(ميلانو)", ru: "(Милан)" };
/** The country's stem, in the cases the words use (Russian: «Италию», «в Италии»). */
const COUNTRY_STEM = { en: "Italy", ar: "إيطاليا", ru: "Итали" };

test("the source states the interim EU wording (legal v1.0.5), in English, Arabic and Russian", () => {
  const en = DATA_LOCATION.en;
  assert.equal(
    en.long,
    "Academy data is stored in Finland (Helsinki), for now. It returns to the Gulf when service there resumes.",
  );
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
      assert.ok(w[f].includes(COUNTRY_STEM[lang]), `${lang}.${f}: the country`);
    }
    assert.ok(w.country.includes(COUNTRY_STEM[lang]), `${lang}.country`);
    assert.ok(w.long.includes(w.short), `${lang}.long holds the short form`);
    assert.ok(w.label.includes(w.short), `${lang}.label holds the short form`);
    assert.ok(w.outside.includes(COUNTRY_STEM[lang]), `${lang}.outside: the country`);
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
    ...contentFiles(join(WEB, "src", "constants", "marketing", "content")),
    join(WEB, "src", "functions", "marketing", "product-bar.function.ts"),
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
      if (/\bleaves? (?:Qatar|Italy)\b/.test(key) && !tr.includes(w.country))
        wrong.push(`country: "${key.slice(0, 70)}"`);
    }
    assert.ok(built >= 25, `${built} translated sentences built from the source`);
    assert.deepEqual(wrong, []);
  });

test("the academy websites' privacy notice names the same place", () => {
  for (const file of [
    "services/platform/service-kit/seed/site-content-elite.ts",
    "apps/sites/sites/scripts/dev-api.mjs",
  ]) {
    const src = readFileSync(join(ROOT, file), "utf8");
    for (const lang of ["en", "ar", "ru"])
      assert.ok(src.includes(DATA_LOCATION[lang].short), `${file}: ${lang} short form`);
  }
});

const PITCH = {
  en: [
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.en.json",
    "apps/academorix/pitch/public/index.html",
  ],
  ar: [
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.ar.json",
    "apps/academorix/pitch/public/ar/index.html",
  ],
  ru: [
    "apps/academorix/pitch/src/content/deck/content/academorix-sales.ru.json",
    "apps/academorix/pitch/public/ru/index.html",
  ],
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
    "a planned move to another region in the UAE",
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
    // the signed move promise (owner-signed interim EU hosting package, 3 Dec 2026, legal v1.0.5)
    "We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.",
    "نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب.",
    "Мы письменно уведомляем академии не менее чем за 14 дней до планового переноса данных в другое место, указывая место и дату. Если перенос вызван сбоем или нарушением работы региона, мы письменно сообщаем об этом в течение 72 часов после начала переноса, указывая место и причину.",
    DATA_LOCATION.en.processing,
    DATA_LOCATION.ar.processing,
    DATA_LOCATION.ru.processing,
  ])
    assert.equal(termIn(s), null, s);
});

/**
 * The UAE as a planned or opening place, and "hosting region", in every language family (CTO ruling
 * 28 Nov 2026, ACA-2543 22c): English, Arabic and Russian, and the twelve on-demand languages (one
 * fixture per language for "hosting region", German for the planned move). Each must fail as text,
 * in a file, in a dictionary entry and in an app catalogue line.
 */
const PLAN_FORMS = {
  en: [
    "A planned AWS region in the UAE (me-central-1). It holds no academy data; any change comes with the notice our DPA sets out",
    "UAE (me-central-1), planned",
    "UAE (planned): opens when signed off",
    "United Arab Emirates · Planned",
    "Planned regions: the UAE, Saudi Arabia and the EU.",
    "Amazon Web Services, me-central-1, opening {{opensOn:uae}}",
    "AWS me-central-1 opens after its sign-off",
    "The UAE region is coming soon: {{opens:uae}}",
    "We intend to move academy data to the UAE.",
    "a move to the UAE is planned",
  ],
  ar: [
    "منطقة AWS مخطّط لها في الإمارات (me-central-1).",
    "المناطق المخطّط لها: الإمارات، والسعودية",
    "الإمارات (me-central-1)، مخطّط لها",
    "وتُفتح {{opensOn:uae}}",
  ],
  ru: [
    "Запланированный регион AWS в ОАЭ (me-central-1).",
    "Запланированные регионы: ОАЭ, Саудовская Аравия",
    "ОАЭ — планируется",
    "ОАЭ (me-central-1), запланирован",
  ],
  // one on-demand language in full: German
  de: [
    "Geplante Regionen: die VAE, Saudi-Arabien und die EU.",
    "Ein geplanter Umzug in die Vereinigten Arabischen Emirate",
    "Die Daten werden in die VAE verlagert.",
    "Apps außerhalb der Hosting-Region brauchen das Ja der Inhaber:in",
  ],
  // "hosting region" in each of the other on-demand languages, as their dictionaries once said it
  fr: [
    "Les applications hors de la région d'hébergement demandent l'accord d'un propriétaire",
    "Un déménagement vers les EAU est prévu.",
  ],
  es: [
    "Las apps fuera de la región de alojamiento necesitan el sí de un propietario",
    "Está previsto el traslado a los EAU.",
  ],
  "pt-BR": [
    "Apps fora da região de hospedagem precisam do sim de um proprietário",
    "Está prevista a mudança para os EAU.",
  ],
  tr: [
    "barındırma bölgesi dışındaki uygulamalar için bir sahibin onayı gerekir",
    "Verilerin BAE'ye taşınması planlanıyor.",
  ],
  fil: [
    "Kailangan ng oo ng owner ang mga app sa labas ng hosting region",
    "Nakaplano ang paglipat sa UAE.",
  ],
  hi: ["होस्टिंग रीजन के बाहर के ऐप्स के लिए मालिक की हाँ ज़रूरी है", "डेटा को यूएई में ले जाने की योजना है।"],
  ur: [
    "ہوسٹنگ ریجن سے باہر کی ایپس کے لیے مالک کی ہاں ضروری ہے",
    "ڈیٹا کو یو اے ای منتقل کیا جائے گا۔",
  ],
  bn: ["হোস্টিং অঞ্চলের বাইরের অ্যাপের জন্য মালিকের হ্যাঁ লাগে", "ডেটা ইউএই-তে স্থানান্তরের পরিকল্পনা আছে।"],
  ml: ["ഹോസ്റ്റിങ് മേഖലയ്ക്ക് പുറത്തുള്ള ആപ്പുകൾക്ക് ഉടമയുടെ അനുമതി വേണം", "ഡാറ്റ യുഎഇയിലേക്ക് മാറ്റും."],
  fa: ["اپ‌های بیرون از منطقه میزبانی به تأیید مالک نیاز دارند", "داده‌ها به امارات منتقل می‌شوند."],
  "zh-Hans": ["托管区域以外的应用需要所有者同意", "数据将迁移至阿联酋。"],
};

for (const [lang, forms] of Object.entries(PLAN_FORMS))
  test(`${lang}: the UAE as a planned or opening place, and "hosting region", fail everywhere`, () => {
    for (const s of forms) {
      assert.ok(termIn(s), s);
      assert.equal(termsInText(`export const S = ${JSON.stringify(s)};`, "x.ts").length, 1, s);
      assert.equal(
        termsInDictionary({ strings: { "Records stay safe.": s } }, "planted.json").length,
        1,
        s,
      );
      assert.equal(
        termsInText(`{\n  "planted.key": ${JSON.stringify(s)}\n}\n`, `${lang}.json`).length,
        1,
        s,
      );
      const planted = structuredClone(pageDoc("data-residency"));
      planted.sections[0].plantedNote = s;
      assert.equal(termsInDocs([["page-data-residency", planted]]).length, 1, s);
    }
  });

test("the place, the operating country and other true UAE words pass in every language", () => {
  for (const s of [
    DATA_LOCATION.en.long,
    DATA_LOCATION.ar.long,
    DATA_LOCATION.ru.long,
    "Academy data is stored in Doha, Qatar.",
    "Doha, Qatar",
    "Academy data is stored in Helsinki, Finland, for now.",
    "Helsinki, Finland",
    "Built in the UAE for GCC academies",
    "Sign in with UAE PASS",
    "Let adults sign in with their UAE PASS. A planned Nafath sign-in follows.",
    "An invitation you received before the places ran out still works until {date}, UAE time.",
    "Academy region: United Arab Emirates · data stored in Qatar",
    "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman, each priced in its own currency.",
    "Planned regions: Saudi Arabia ({{opens:ksa}}), the EU ({{opens:eu}}), Kuwait, Bahrain, Oman and the US.",
    "Our first pool outside the UAE, opening in January.",
    "صُمِّم في الإمارات لأكاديميات الخليج",
    "تُخزَّن بيانات الأكاديمية في قطر (الدوحة).",
    "مخطط الملعب",
    "Сделано в ОАЭ для академий Залива",
    "Данные академии хранятся в Катаре (Доха).",
    "Geplante Regionen: Saudi-Arabien ({{opens:ksa}}), die EU ({{opens:eu}}), Kuwait, Bahrain, Oman und die USA.",
    "In den VAE entwickelt, für Akademien am Golf",
    "Les tableaux et plans de séance de l'équipe",
    "UAE WPS salary file and a bank transfer sheet",
  ])
    assert.equal(termIn(s), null, s);
});

const plant = (file, line) => {
  const text = readFileSync(join(ROOT, file), "utf8");
  assert.deepEqual(termsInText(text, file), [], `${file} is clean before planting`);
  return `${text}\n${line}\n`;
};

for (const file of [
  "apps/academorix/landing/src/functions/marketing/residency.function.ts",
  "packages/academorix/domain/src/core/platform/data-regions.ts",
  "apps/academorix/pitch/src/content/deck/content/academorix-sales.ru.json",
  "apps/academorix/pitch/public/ar/index.html",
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
    "apps/academorix/console/src/components/platform/data-region.tsx",
    (s) => `const NOTE = ${JSON.stringify(s)};`,
  ],
  ["apps/academorix/console/src/main.tsx", (s) => `// ${s}`],
  ["apps/academorix/mobile/src/app/settings.tsx", (s) => `const NOTE = ${JSON.stringify(s)};`],
  ["apps/academorix/mobile/src/app/_layout.tsx", (s) => `<Text>${s}</Text>`],
  ["apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored.mdx", (s) => s],
  ["apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored.ar.mdx", (s) => s],
  [
    "apps/academorix/landing/src/constants/marketing/content/docs/land/trust.constant.ts",
    (s) => `  note: ${JSON.stringify(s)},`,
  ],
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
    const [file, part] = marketingParts(locale).find(([f]) =>
      f.endsWith(`/${locale}/site.constant.ts`),
    );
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

/* ------------------------------------------- 6. the UAE operates; Qatar is where data is stored */

// Within one sentence (no full stop, semicolon or line break between), either order.
const NEAR = String.raw`[^.;!?؛\n]{0,80}?`;
const UAE_EN = String.raw`\b(?:UAE|United Arab Emirates)\b`;
const STORED_EN = String.raw`\b(?:stor(?:e|ed|es|ing|age)|host(?:ed|s|ing)?|servers?|data[\s-]+(?:location|residency|cent(?:re|er)s?))\b`;
const UAE_AR = String.raw`الإمارات(?!ي)`;
const STORED_AR = String.raw`(?:تخزين|تخزن|يخزن|مخزن\p{L}*|مستضاف\p{L}*|تستضاف|يستضاف|استضاف\p{L}*|خوادم|خادم|موقع\s+البيانات|مركز\s+البيانات|مراكز\s+البيانات)`;
const UAE_RU = String.raw`(?:ОАЭ|Объедин[её]нн\p{L}*\s+Арабск\p{L}*\s+Эмират\p{L}*|Эмират\p{L}*)`;
const STORED_RU = String.raw`(?:хран\p{L}*|размещ\p{L}*|хостинг\p{L}*|сервер\p{L}*|дата-центр\p{L}*|центр\p{L}*\s+обработки\s+данных|местоположени\p{L}*\s+данных)`;
const either = (a, b, flags) => new RegExp(`${a}${NEAR}${b}|${b}${NEAR}${a}`, flags);
const UAE_STORED = [
  either(UAE_EN, STORED_EN, "iu"),
  either(UAE_AR, STORED_AR, "u"),
  either(UAE_RU, STORED_RU, "iu"),
];
/** The hosting text's country: a string that names it says where data is stored. */
const QATAR =
  /\b(?:Qatar|Doha|Italy|Milan)\b|قطر|الدوحة|إيطاليا|ميلانو|Катар\p{L}*|Дох\p{L}*|Итали\p{L}*|Милан\p{L}*/u;

/** The words that pair the UAE with storage in a user-facing string, or null. */
export const uaeStoredIn = (text) => {
  const s = bare(untagged(text));
  if (QATAR.test(s)) return null;
  for (const re of UAE_STORED) {
    const m = s.match(re);
    if (m) return m[0];
  }
  return null;
};

const found6 = (where, text) => {
  const m = typeof text === "string" ? uaeStoredIn(text) : null;
  return m ? [`${where}: "${m}"`] : [];
};

/** Every string of the served documents, in English and drafted into Arabic and Russian. */
export function uaeStoredInDocs(docs, dict = null) {
  const out = [];
  for (const [id, doc] of docs)
    walk(dict ? translate(doc, dict).value : doc, id, (t, path) => out.push(...found6(path, t)));
  return out;
}

/** Every entry of a dictionary (`{ strings }`), key and translation; the legal part as in 2. */
export function uaeStoredInDictionary(dict, name, legal = {}) {
  const out = [];
  for (const [en, tr] of Object.entries(dict.strings ?? {})) {
    if (Object.hasOwn(legal, en) && legal[en] === tr) continue;
    out.push(
      ...found6(`${name}: "${en.slice(0, 60)}"`, en),
      ...found6(`${name}: "${en.slice(0, 60)}"`, tr),
    );
  }
  return out;
}

/** Every value of an app catalogue (`{ key: text }`, nested objects walked). */
export function uaeStoredInCatalogue(catalogue, name) {
  const out = [];
  walk(catalogue, name, (t, path) => out.push(...found6(path, t)));
  return out;
}

/** Every line of a text a person reads (an article, a served page, a listing). */
export const uaeStoredInText = (text, name) =>
  text.split("\n").flatMap((line, i) => found6(`${name}:${i + 1}`, line));

const CATALOGUES = join(ROOT, "packages/figentra/i18n/assets/lang");
const catalogueFiles = (dir = CATALOGUES) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? catalogueFiles(path)
      : name.endsWith(".json")
        ? [path]
        : [];
  });

const { LIVE_SHOTS } = await import("../../src/constants/marketing/live-shots/index.ts");
const { hostedHere } = await import("../../src/components/land/kit/live-shot-hosting.ts");
/** A live product screen as the site draws it, as the words a person reads. */
const shotWords = async (key) =>
  hostedHere(key, (await LIVE_SHOTS[key]()).default.html)
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ");

/**
 * The region chip's label and the sign-up card's subline, as the console and operator build them. A
 * catalogue that lacks the hosting text (Russian, with no native review recorded; CTO ruling of
 * 29 Nov 2026) shows the English one, as the apps' translator does.
 */
const chipLabel = (catalogue, region, lang) => {
  const h = dataRegionHosting(region, lang);
  const name = region.name[lang] ?? region.name.en;
  const label = catalogue["dataRegion.chipLabel"] ?? APP_CATALOGUE.en["dataRegion.chipLabel"];
  return h ? label.replace("{region}", name).replace("{stored}", h.storedIn) : name;
};

const APP_CATALOGUE = Object.fromEntries(
  ["en", "ar", "ru"].map((lang) => [
    lang,
    JSON.parse(readFileSync(join(CATALOGUES, `${lang}.json`), "utf8")),
  ]),
);

for (const [locale, dict] of Object.entries(LOCALES))
  test(`${locale}: no page, menu or setting pairs the UAE with stored data`, () => {
    const docs = served();
    assert.ok(docs.length > 100, `scanned ${docs.length} documents`);
    assert.deepEqual(uaeStoredInDocs(docs, dict), []);
  });

test("no dictionary entry or served language file pairs the UAE with stored data", () => {
  const found = ["ar", "ru"].flatMap((locale) =>
    marketingParts(locale).flatMap(([file, part]) => uaeStoredInDictionary(part, file)),
  );
  const legalOf = { "ar.json": legalPart("ar"), "ru.json": legalPart("ru") };
  const files = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.ok(files.length >= 14, `${files.length} language files`);
  for (const f of files)
    found.push(
      ...uaeStoredInDictionary(JSON.parse(readFileSync(join(I18N, f), "utf8")), f, legalOf[f]),
    );
  assert.deepEqual(found, []);
});

test("no app catalogue value, in any of the fifteen languages, pairs the UAE with stored data", () => {
  const files = catalogueFiles();
  assert.ok(files.length >= 15, `${files.length} catalogues`);
  const found = files.flatMap((f) =>
    uaeStoredInCatalogue(JSON.parse(readFileSync(f, "utf8")), relative(ROOT, f)),
  );
  assert.deepEqual(found, []);
});

test("the region chip and the sign-up card name the UAE as the region and Italy as the store", () => {
  const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae");
  assert.equal(
    chipLabel(APP_CATALOGUE.en, uae, "en"),
    "Academy region: United Arab Emirates · data stored in Finland, for now",
  );
  assert.equal(dataRegionHosting(uae, "en").stored, "Data stored in Helsinki, Finland, for now");
  const found = [];
  for (const region of DATA_REGION_REGISTRY)
    for (const lang of ["en", "ar", "ru"]) {
      const h = dataRegionHosting(region, lang);
      for (const s of [
        region.name[lang],
        region.shortName[lang],
        chipLabel(APP_CATALOGUE[lang], region, lang),
      ])
        found.push(...found6(`${region.id} ${lang}`, s));
      if (h) {
        for (const s of [h.name, h.note, h.stored, h.storedIn])
          found.push(...found6(`${region.id} ${lang} hosting`, s));
        assert.ok(
          QATAR.test(h.stored) && QATAR.test(h.storedIn),
          `${region.id} ${lang}: the stored lines name the hosting country`,
        );
      }
    }
  assert.deepEqual(found, []);
});

test("the pitch deck, help articles, help corpora and store listing pair the UAE with storage nowhere", () => {
  const texts = [
    ...Object.values(PITCH).flat(),
    ...sourceFiles(join(ROOT, "apps/academorix/docs/src/content"), /\.mdx$/).map((f) =>
      relative(ROOT, f),
    ),
    ...sourceFiles(join(ROOT, "services/academorix/assistant/src/modules/assistant/generated")).map(
      (f) => relative(ROOT, f),
    ),
    ...STORE_TEXT.flatMap((p) => sourceFiles(join(ROOT, p), /\.(json|md)$/)).map((f) =>
      relative(ROOT, f),
    ),
  ];
  assert.ok(texts.length > 40, `${texts.length} texts`);
  // a generated corpus is one long string literal: its "\n" escapes are its lines
  const found = texts.flatMap((f) =>
    uaeStoredInText(readFileSync(join(ROOT, f), "utf8").replace(/\\n/g, "\n"), f),
  );
  assert.deepEqual(found, []);
});

test("no live product screen, as the site draws it, pairs the UAE with stored data", async () => {
  const keys = Object.keys(LIVE_SHOTS);
  assert.ok(keys.length > 300, `scanned ${keys.length} live shots`);
  const found = [];
  for (const key of keys) found.push(...found6(key, await shotWords(key)));
  assert.deepEqual(found, []);
});

/** One fixture per form: every one must fail, as a string and planted where people read it. */
const UAE_STORED_FORMS = {
  en: [
    "Academy data is stored in the UAE.",
    "Hosted in the United Arab Emirates (me-central-1).",
    "UAE · stored",
    "Data location: UAE",
    "Our servers in the UAE",
    "United Arab Emirates data centre",
    "Data residency: United Arab Emirates",
    "Academy region: United Arab Emirates · data stored in Dubai",
    "Our planned hosting in its UAE region",
  ],
  ar: [
    "تُخزَّن بيانات الأكاديمية في الإمارات.",
    "البيانات مستضافة في الإمارات العربية المتحدة",
    "موقع البيانات: الإمارات",
    "خوادمنا في الإمارات",
    "منطقة الأكاديمية: الإمارات العربية المتحدة · البيانات مخزّنة في دبي",
  ],
  ru: [
    "Данные академии хранятся в ОАЭ.",
    "Размещение в Объединённых Арабских Эмиратах",
    "Местоположение данных: ОАЭ",
    "Наши серверы в ОАЭ",
    "Регион академии: Объединённые Арабские Эмираты · данные хранятся в Дубае",
  ],
};

for (const [lang, forms] of Object.entries(UAE_STORED_FORMS))
  test(`${lang}: every pairing of the UAE with stored data fails, planted in a document, a dictionary and a catalogue`, () => {
    for (const s of forms) {
      assert.ok(uaeStoredIn(s), s);
      const planted = structuredClone(pageDoc("data-residency"));
      planted.sections[0].plantedNote = s;
      assert.equal(uaeStoredInDocs([["page-data-residency", planted]]).length, 1, s);
      assert.equal(
        uaeStoredInDictionary({ strings: { "Records stay safe.": s } }, "planted.json").length,
        1,
        s,
      );
      assert.equal(
        uaeStoredInCatalogue({ ...APP_CATALOGUE[lang], "planted.key": s }, `${lang}.json`).length,
        1,
        s,
      );
      assert.equal(uaeStoredInText(`<p>${s}</p>`, "planted.mdx").length, 1, s);
    }
  });

test("the region, Qatar's hosting text and other true UAE words are not claims", () => {
  for (const s of [
    "Academy region: United Arab Emirates · data stored in Qatar",
    "منطقة الأكاديمية: الإمارات العربية المتحدة · البيانات مخزّنة في قطر",
    "Регион академии: Объединённые Арабские Эмираты · данные хранятся в Катаре",
    "Academy region: United Arab Emirates · data stored in Finland, for now",
    "United Arab Emirates",
    "Where does your academy operate? United Arab Emirates",
    "UAE (me-central-1), planned",
    "A planned AWS region in the UAE (me-central-1). It holds no academy data; any change comes with the notice our DPA sets out",
    "Sign in with UAE PASS",
    "VAT in the UAE is 5%",
    "الهوية الإماراتية الرقمية",
    "ОАЭ — планируется",
  ])
    assert.equal(uaeStoredIn(s), null, s);
});

/* ------------------------------- 7. Qatar and Doha are no longer where academy data is stored */

// Legal v1.0.5 (the owner-signed interim EU hosting of 3 Dec 2026, ACA-3137): academy data is
// stored in Finland (Helsinki), for now. Qatar and Doha may still be a country an academy is in, a
// currency or a price list; never where data is stored, hosted or kept.
const GULF_EN = String.raw`\b(?:Qatar|Doha)\b`;
const GULF_AR = String.raw`(?:قطر(?!ي)|الدوحة)`;
const KEPT_AR = String.raw`(?:${STORED_AR}|\p{L}*حفظ\p{L}*|بيانات\p{L}*)`;
const GULF_RU = String.raw`(?:Катар(?!ск)\p{L}*|Дох[аеиуой](?!\p{L}))`;
const GULF_STORED = [
  either(GULF_EN, STORED_EN, "iu"),
  either(GULF_AR, KEPT_AR, "u"),
  either(GULF_RU, STORED_RU, "iu"),
];
const GULF_ANY = new RegExp(`${GULF_EN}|${GULF_AR}|${GULF_RU}`, "iu");
/** The interim place in the dictionary's language: an English line naming it keeps it. */
const INTERIM_IN = { ar: /إيطاليا|ميلانو/u, ru: /Итали\p{L}*|Милан\p{L}*/u };

/** The words that put stored data in Qatar or Doha, or null. */
export const gulfStoredIn = (text) => {
  const s = bare(untagged(text));
  for (const re of GULF_STORED) {
    const m = s.match(re);
    if (m) return m[0];
  }
  return null;
};

/** Entries of a dictionary that store data in Qatar or Doha, or turn Italy or Milan into either. */
export function gulfStoredInDictionary(dict, name, locale, legal = {}) {
  const out = [];
  for (const [en, tr] of Object.entries(dict.strings ?? {})) {
    if (Object.hasOwn(legal, en) && legal[en] === tr) continue;
    const m = gulfStoredIn(en) ?? (typeof tr === "string" ? gulfStoredIn(tr) : null);
    if (m) {
      out.push(`${name}: "${en.slice(0, 60)}" stores data in "${m}"`);
      continue;
    }
    if (typeof tr !== "string" || !/\b(?:Italy|Milan)\b/.test(en)) continue;
    if (GULF_ANY.test(bare(tr))) out.push(`${name}: "${en.slice(0, 60)}" says Qatar or Doha`);
    else if (INTERIM_IN[locale] && !INTERIM_IN[locale].test(bare(tr)))
      out.push(`${name}: "${en.slice(0, 60)}" loses Italy or Milan`);
  }
  return out;
}

test("no dictionary entry or served language file puts stored data in Qatar or Doha", () => {
  const found = ["ar", "ru"].flatMap((locale) =>
    marketingParts(locale).flatMap(([file, part]) => gulfStoredInDictionary(part, file, locale)),
  );
  const legalOf = { "ar.json": legalPart("ar"), "ru.json": legalPart("ru") };
  const files = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.ok(files.length >= 14, `${files.length} language files`);
  for (const f of files)
    found.push(
      ...gulfStoredInDictionary(
        JSON.parse(readFileSync(join(I18N, f), "utf8")),
        f,
        f.replace(/\.json$/, ""),
        legalOf[f],
      ),
    );
  assert.deepEqual(found, []);
});

test("the Arabic organisations line keeps the data in Italy, as the English says", () => {
  const en =
    "Where your data is kept, checked today: records, files and video, backups and website form entries in Finland; the Assistant, when on, in the US or EU";
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const tr = dict.strings[en];
    if (tr === undefined && lang === "ru") continue;
    assert.ok(tr, `${lang}: translated`);
    assert.match(bare(tr), INTERIM_IN[lang], lang);
    assert.doesNotMatch(bare(tr), GULF_ANY, lang);
  }
});

test("the Qatar and Doha guard catches each form, planted, and passes the true Gulf words", () => {
  for (const s of [
    "Data hosted in Doha, Qatar",
    "Academy data is stored in Qatar.",
    "أين تُحفظ بياناتك: السجلات والملفات في قطر",
    "البيانات مستضافة في الدوحة",
    "Данные академий хранятся в Катаре",
    "Серверы в Дохе",
  ]) {
    assert.ok(gulfStoredIn(s), s);
    assert.equal(
      gulfStoredInDictionary({ strings: { "Records stay safe.": s } }, "planted.json", "ar").length,
      1,
      s,
    );
  }
  // an English line naming Italy or Milan, translated with Qatar or Doha, or without the place
  for (const [locale, tr] of [
    ["ar", "البيانات في قطر"],
    ["ar", "البيانات في الدوحة"],
    ["ru", "Данные в Катаре"],
    ["ar", "البيانات هنا"],
  ])
    assert.equal(
      gulfStoredInDictionary(
        { strings: { "Data in Helsinki, Finland": tr } },
        "planted.json",
        locale,
      ).length,
      1,
      tr,
    );
  for (const s of [
    "Prices in Qatari riyals.",
    "الأسعار بالريال القطري.",
    "الخطط نفسها في الإمارات والسعودية وقطر والكويت والبحرين وسلطنة عمان، لكل بلد سعره بعملته.",
    "Те же тарифы в ОАЭ, Саудовской Аравии, Катаре, Кувейте, Бахрейне и Омане.",
    "Катарский риал",
    "Qatar",
    "قطر",
  ])
    assert.equal(gulfStoredIn(s), null, s);
});
