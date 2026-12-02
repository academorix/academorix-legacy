/**
 * Guardrail (ACA-3094, CTO option B for ACA-2795): the Academorix column of the compare pages reads
 * only development's landing truth and settled claims, and the pages never write an Academorix cell
 * of their own. What this test holds:
 *
 *   1. `compare-column.constant.ts` imports only the truth and claims modules, and only the names
 *      listed below: the company facts (`DATA_LOCATION`: where data is stored, legal v2.2), the
 *      integrations table, the plan facts (plans, trial plan, add-on status), the landing's
 *      production list (`production-config.function.ts`, ACA-2971), the store listings (`STORE_URLS`), the
 *      price and plan-value tokens, and the locale helpers. Nothing else can decide a cell.
 *   2. Its reader (`compare-column.function.ts`) adds only the words (the compare copy table, the
 *      locale's dictionary), the public catalogue's sign-up switch and the token filler.
 *   3. The pages (`compare-pages.function.ts`, `compare-pages.constant.ts`, `compare-route.tsx`,
 *      the app routes) reach the column only through `getAcademorixColumn`: none of them imports
 *      `academorixColumn`, a truth module or a price module.
 *   4. The settled claims as the column prints them: "Prices exclude VAT; VAT is added where the
 *      law requires it." is the one VAT line (ACA-3112); no "No VAT" claim; no
 *      figure is typed (prices and plan values are tokens); the trial line shows only while sign-up
 *      is open; no word says sign-up is closed or by invitation; no competitor is named.
 *   5. The words: the Arabic table keeps every placeholder and token of its English key, writes the
 *      brand أكاديموريكس and never "Academorix"; the page copy has the same placeholders in both.
 *   6. The competitor column: every cited fact has an `https://` source and a `YYYY-MM-DD` date, and
 *      a page is published only when every topic has one (`isPublishable`).
 *
 * Run: `node scripts/run-node-tests.mjs scripts/__tests__/compare-column-sources.test.mjs`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const read = (rel) => readFileSync(join(WEB, rel), "utf8");

const COLUMN = "src/constants/marketing/content/compare-column.constant.ts";
const READER = "src/functions/marketing/compare-column.function.ts";
const PAGES = [
  "src/functions/marketing/compare-pages.function.ts",
  "src/constants/marketing/content/compare-pages.constant.ts",
  "src/constants/marketing/content/compare-words.constant.ts",
  "src/components/land/routes/compare-route.tsx",
  "src/app/[locale]/compare/page.tsx",
  "src/app/[locale]/compare/opengraph-image.tsx",
  "src/app/[locale]/compare/[slug]/page.tsx",
  "src/app/[locale]/compare/[slug]/opengraph-image.tsx",
];

/** Every `import … from "<spec>"` of a source: spec -> the names it imports (types included). */
function importsOf(src) {
  const out = new Map();
  for (const m of src.matchAll(/import\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g)) {
    const names = [...m[2].matchAll(/(?:type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+[\w$]+)?/g)]
      .map((n) => n[1])
      .filter((n) => n !== "type");
    out.set(m[3], [...(out.get(m[3]) ?? []), ...names]);
  }
  return out;
}

/** The truth and claims modules the column may read, each name it may take, and why. */
const COLUMN_SOURCES = new Map([
  [
    "@academorix/domain/company-facts",
    { names: ["DATA_LOCATION", "DataLocationWords"], why: "where data is stored (legal v2.2)" },
  ],
  [
    "@academorix/domain",
    { names: ["INTEGRATIONS", "IntegrationId"], why: "the integrations table" },
  ],
  [
    "../../../functions/i18n/locale.function",
    { names: ["intlTag", "Locale"], why: "the page's language (lists, Latin digits)" },
  ],
  [
    "../../../functions/marketing/plan-facts.function",
    {
      names: ["ACADEMY_PLAN_IDS", "ACADEMY_PLANS", "TRIAL_PLAN", "isAddOnComing", "AcademyPlanId"],
      why: "the plans, the trial plan, an add-on's status",
    },
  ],
  [
    "../../../functions/marketing/production-config.function",
    { names: ["isChannelNotConfigured"], why: "what production cannot run (ACA-2971)" },
  ],
  [
    "../../../functions/marketing/site.function",
    { names: ["STORE_URLS"], why: "the two store listings" },
  ],
  [
    "../prices/plan-tokens.constant",
    { names: ["planValue"], why: "plan-value tokens, never a figure" },
  ],
  ["../prices/tokens.constant", { names: ["price"], why: "price tokens, never an amount" }],
]);

test("the column imports only the truth and claims modules, and only their listed names", () => {
  const imports = importsOf(read(COLUMN));
  assert.ok(imports.size > 0, "no import read from the column module");
  for (const [spec, names] of imports) {
    const allowed = COLUMN_SOURCES.get(spec);
    assert.ok(allowed, `the column imports ${spec}, which is not a truth or claims module`);
    for (const n of names)
      assert.ok(allowed.names.includes(n), `the column takes ${n} from ${spec} (${allowed.why})`);
  }
});

test("the reader adds only words, the sign-up switch and the token filler", () => {
  const allowed = new Map([
    ["@/src/functions/i18n/locale.function", ["Locale"]],
    [
      "@/src/constants/marketing/content/compare-column.constant",
      [
        "BUILD_FACTS",
        "ENGLISH_WORDS",
        "academorixColumn",
        "AcademorixColumn",
        "ColumnFacts",
        "Words",
      ],
    ],
    ["@/src/constants/marketing/content/dictionaries.constant", ["loadDictionary"]],
    ["@/src/constants/marketing/content/compare-words.constant", ["COMPARE_COLUMN_AR"]],
    ["@/src/constants/website/catalogue.constant", ["getCatalogue", "withPriceTokens"]],
  ]);
  for (const [spec, names] of importsOf(read(READER))) {
    const ok = allowed.get(spec);
    assert.ok(ok, `the column's reader imports ${spec}`);
    for (const n of names) assert.ok(ok.includes(n), `the column's reader takes ${n} from ${spec}`);
  }
  // The catalogue gives the sign-up switch and nothing else about Academorix.
  assert.match(read(READER), /signup\?\.inviteOnly !== true/);
});

test("the pages reach the Academorix column only through getAcademorixColumn", () => {
  const forbidden = [
    /^@academorix\/domain/,
    /plan-facts\.function$/,
    /production-config(?:\.function)?$/,
    /\/prices\//,
    /catalogue\.constant$/,
    /site\.function$/,
  ];
  for (const file of PAGES) {
    const src = read(file);
    for (const [spec, names] of importsOf(src)) {
      for (const f of forbidden)
        if (!(file.endsWith("compare-route.tsx") && spec.endsWith("site.function")))
          assert.doesNotMatch(spec, f, `${file} imports ${spec}: a page never decides a cell`);
      if (spec.endsWith("compare-column.constant"))
        for (const n of names)
          assert.ok(
            ["COMPARE_TOPICS", "CompareTopic", "OurCell"].includes(n),
            `${file} takes ${n} from the column module: only the topic list and the cell type`,
          );
    }
    assert.doesNotMatch(src, /\bacademorixColumn\(/, `${file} builds the column itself`);
  }
  // The route takes only the site's name and origin rules from site.function.
  const site = importsOf(read("src/components/land/routes/compare-route.tsx")).get(
    "@/src/functions/marketing/site.function",
  );
  assert.deepEqual([...(site ?? [])].sort(), ["INDEXABLE", "SITE_NAME", "absoluteUrl"]);
  assert.match(
    read("src/functions/marketing/compare-pages.function.ts"),
    /await getAcademorixColumn\(locale\)/,
  );
});

const column = await import(`${C}/compare-column.constant.ts`);
const pages = await import(`${C}/compare-pages.constant.ts`);
const words = await import(`${C}/compare-words.constant.ts`);
const { DATA_LOCATION } = await import("@academorix/domain/company-facts");

const OPEN = { iphoneListed: true, androidListed: true, signupOpen: true };
const arWords = (en) => words.COMPARE_COLUMN_AR[en] ?? en;
const tokenless = (s) => s.replace(/\{\{[^}]*\}\}/g, "");
const NAMES = pages.COMPETITOR_IDS.map((id) => pages.COMPETITORS[id].name);

test("the settled claims, as the column prints them", () => {
  const en = column.academorixColumn(OPEN, "en");
  const VAT_LINE = "Prices exclude VAT; VAT is added where the law requires it.";
  assert.equal(column.COMPARE_WORDS.vat, VAT_LINE);
  const vat = Object.values(column.COMPARE_WORDS).filter((w) => /\bVAT\b/.test(w));
  assert.deepEqual(vat, [VAT_LINE], "one VAT line, the ruling's");
  assert.ok(en.pricing.text.includes(VAT_LINE));
  for (const w of Object.values(column.COMPARE_WORDS))
    assert.doesNotMatch(w, /\bno VAT\b|VAT[- ]free|VAT (?:is )?not charged/i, w);
  // Sign-up is open: the trial line shows; were it closed, the line goes and nothing says closed.
  assert.match(en.pricing.text, /\{\{plan:trial\.days\}\}-day free trial/);
  const closed = column.academorixColumn({ ...OPEN, signupOpen: false }, "en");
  assert.doesNotMatch(closed.pricing.text, /trial/);
  for (const w of Object.values(column.COMPARE_WORDS))
    assert.doesNotMatch(w, /invit|closed|waiting list|VAT invoice|tax invoice/i, w);
  // No price, fee, trial length or plan limit is typed: they are tokens. (Product rules such as
  // "under 18" and a standard's name such as ISO/IEC 27001 are words, not plan values.)
  const FIGURE =
    /\d+(?:[.,]\d+)?\s*%|\b(?:AED|SAR|QAR|KWD|BHD|OMR|EGP|JOD|USD|EUR|GBP)\s?\d|\d+-day|\b\d+\s*(?:days?|months?|branches|athletes|seats|members)\b/;
  for (const topic of column.COMPARE_TOPICS)
    assert.doesNotMatch(
      tokenless(en[topic].text),
      FIGURE,
      `${topic} types a figure: ${en[topic].text}`,
    );
  // Where data is stored is the legal text itself, never the column's own words.
  assert.equal(en.hosting.text, `${DATA_LOCATION.en.long} ${DATA_LOCATION.en.processing}`);
  assert.equal(column.academorixColumn(OPEN, "ar", arWords).hosting.legalEnglish, false);
  assert.equal(column.academorixColumn(OPEN, "ru").hosting.legalEnglish, true);
});

test("the column names no competitor, in English or Arabic", () => {
  for (const [locale, t] of [
    ["en", column.ENGLISH_WORDS],
    ["ar", arWords],
  ]) {
    const col = column.academorixColumn(OPEN, locale, t);
    for (const topic of column.COMPARE_TOPICS)
      for (const name of NAMES)
        assert.ok(!col[topic].text.includes(name), `${locale} ${topic} names ${name}`);
  }
});

/** The `{name}` placeholders and `{{…}}` tokens of a string, sorted. */
const marks = (s) => [...s.matchAll(/\{\{[^}]*\}\}|\{[a-zA-Z]+\}/g)].map((m) => m[0]).sort();

test("the Arabic keeps every placeholder and writes the brand أكاديموريكس", () => {
  const english = new Set([
    ...Object.values(column.COMPARE_WORDS),
    ...Object.values(column.INTEGRATION_WORDS),
  ]);
  for (const [en, ar] of Object.entries(words.COMPARE_COLUMN_AR)) {
    assert.ok(english.has(en), `an Arabic entry for a string the column does not print: ${en}`);
    assert.deepEqual(marks(ar), marks(en), `placeholders differ: ${en}`);
    assert.doesNotMatch(ar, /Academorix/i, `the brand in Latin letters: ${ar}`);
  }
  assert.match(
    words.COMPARE_COLUMN_AR["Academorix adds a fee to each card payment: {fees}."],
    /أكاديموريكس/,
  );
  const { en, ar } = words.COMPARE_COPY;
  for (const key of Object.keys(en)) {
    if (key === "topics") continue;
    assert.deepEqual(marks(ar[key]), marks(en[key]), `copy ${key}: placeholders differ`);
    assert.doesNotMatch(ar[key], /Academorix/i, `copy ${key}: the brand in Latin letters`);
  }
  assert.equal(ar.ours, "أكاديموريكس");
  assert.deepEqual(Object.keys(ar.topics).sort(), [...column.COMPARE_TOPICS].sort());
  assert.deepEqual(Object.keys(en.topics).sort(), [...column.COMPARE_TOPICS].sort());
});

test("competitor facts are cited, and only a fully cited page is published", () => {
  for (const id of pages.COMPETITOR_IDS) {
    for (const [topic, fact] of Object.entries(pages.COMPETITOR_FACTS[id])) {
      assert.ok(column.COMPARE_TOPICS.includes(topic), `${id}: unknown topic ${topic}`);
      assert.match(fact.source.url, /^https:\/\//, `${id} ${topic}: the source is not https`);
      assert.match(fact.source.checkedOn, /^\d{4}-\d{2}-\d{2}$/, `${id} ${topic}: no date`);
      assert.ok(fact.text.trim().length > 0, `${id} ${topic}: no words`);
    }
    if (pages.COMPARE_PUBLISHED[id])
      assert.ok(pages.isPublishable(id), `${id} is published with a placeholder cell`);
    // A topic with no cited fact is a placeholder, never a guess.
    for (const topic of column.COMPARE_TOPICS)
      if (!pages.COMPETITOR_FACTS[id][topic])
        assert.deepEqual(pages.competitorCell(id, topic), { kind: "placeholder" });
  }
  assert.deepEqual(
    pages.COMPETITOR_IDS.map((id) => pages.comparePath(id)),
    ["/compare/spond", "/compare/360player", "/compare/teamsnap", "/compare/tamarran"],
  );
});
