/**
 * Guard (ACA-3137 wave e2): academy data is hosted on Amazon Web Services in Milan, Italy, for now
 * (legal v1.0.5 DPA §8, the owner-signed interim EU hosting package of 3 Dec 2026, FIG-88). No public
 * text, and no source a public text is built from, names Doha, Qatar or "GCC only" as where academy
 * data is hosted or stored now, and no map draws its stored-data point at Doha.
 *
 * Scanned, sentence by sentence (a sentence is a claim when it names the place AND a hosting word, and
 * puts it neither in the past nor on hold; currency phrases and Arabic vowel marks are removed first,
 * and a ";" or "?" never splits a hosting word from its place):
 * - the public help corpus: its sources (the product, demo, AI, pricing and safety pages that
 *   services/scripts/public-help-corpus-gen.ts compiles) and the generated file;
 * - residency.json (apps/academorix/docs/src/internal/api, generated from processors.ts and data-regions.ts);
 * - every landing document the site and the seed serve (so /trust, /trust/data-residency and the served
 *   legal pages), the site settings (the footer and landing residency lines), and the Arabic and
 *   Russian dictionaries over them, plus the generated public/i18n/ar.json;
 * - the en and ar catalogues (packages and apps `assets/lang/{en,ar}`, flat and per namespace).
 * The maps' stored-data points: the /trust/data-residency hero, the /trust residency map, the /ai
 * safety step, the home data band's live shot and the company map.
 *
 * Wave e3 (CTO rulings of 3 Dec 2026, cutover-blocking) adds:
 * - the academy AI notice: its "To whom" line names Milan, Italy, for now, never Doha or Qatar, and
 *   AI_NOTICE_VERSION moved past 2026-11-30.1, so an academy that accepted the old words is asked again;
 * - the family consent's processing point (F5 part 4 row 5) keeps the video-analysis clause omitted;
 * - legal v1.0.5 ships without the Doha sentence, with the 3 December 2026 date and Saudi Arabia
 *   paused with no region code;
 * - cutover (a): the policy templates a NEW academy website is seeded with name no Doha, Qatar or
 *   UAE-only hosting;
 * - cutover (b): a hosting claim read from Sanity (the Contact map's `flight.doha` and `flight.mapHome`,
 *   or any line naming where data is hosted) shows the repository's signed words, never the dataset's.
 *
 * Wave e4 (CTO, 3 Dec 2026) adds: legal v1.0.5 and later (every version folder from 1.0.5 on, but the
 * frozen v2.2 and v2.2.1) and the generated legal modules the site serves name no Google Cloud, GCP or
 * Google Cloud project in a hosting, deploy or run sentence, in English or Arabic
 * (googleCloudHostingClaims); v1.0.5 keeps its Encore Cloud line with no hosting place.
 *
 * Wave e5 (Lukas's wording check and the CTO ruling RULING-e5, 3 Dec 2026) adds: the Terms' signed
 * 72-hour sentences; no "kept as an archive" line; no single-exception claim; "for now" on every short
 * Milan, Italy label; no storage place for the website, demo and founding forms; no Doha, me-central1
 * or europe-west4 in the ops lines, the processor register or residency.json; the help article's signed
 * sentences and «(مؤقتاً)»; the derived catalogue lines carry their nearest signed sentence verbatim and
 * not the unsigned rewording; the Encore Cloud line has no tracing; and the Sanity override catches the
 * single-exception and Italy lines too.
 *
 * Allowed: the region model's paused list (the UAE, Bahrain and Saudi Arabia "paused due to current
 * circumstances" in the `residency` namespace names no Doha); the frozen legal records (v1.0 to v1.0.4,
 * v2.2 and v2.2.1, in `legal-v1.generated.ts`, `legal-v22.generated.ts` and the docs legal folders) are
 * records and are not scanned. PENDING_CTO named the catalogue lines waiting for a CTO decision; since
 * wave e3 it is empty, and nothing may join it.
 *
 * Run: `pnpm --filter @academorix/landing test` (or `node scripts/run-node-tests.mjs` on this file).
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = resolve(WEB, "../../..");
// The app's `@/` alias (tsconfig paths): to an absolute path, which ts-resolve then gives its extension.
registerHooks({
  resolve(specifier, ctx, next) {
    return next(specifier.startsWith("@/") ? join(WEB, specifier.slice(2)) : specifier, ctx);
  },
});

const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_SITE_SETTINGS } = await import(`${C}/local.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const LAND = `${C}/docs/land`;
const CORPUS_SOURCES = [
  (await import(`${LAND}/platform.constant.ts`)).DOCS,
  (await import(`${LAND}/demo.constant.ts`)).DOCS,
  (await import(`${LAND}/ai.constant.ts`)).DOCS,
  (await import(`${LAND}/pricing.constant.ts`)).PRICING_PAGES,
  (await import(`${LAND}/safety.constant.ts`)).DOCS,
];

/**
 * Arabic letters and vowel marks only: the Arabic comma, semicolon, question mark, full stop and digits
 * end a word, so "الدوحة، قطر،" is two place names (the whole Arabic block hid them).
 */
const AR_CHAR = "\\u0621-\\u065F\\u0670-\\u06D3";
/** Arabic vowel marks, the superscript alef and the tatweel: dropped before matching, so "قَطَر" is "قطر". */
const AR_MARKS = /[\u064B-\u0652\u0670\u0640]/g;
/** Currencies, as bound phrases: removed before matching, so "Qatari" elsewhere still counts as the place. */
const CURRENCY = /\bQatari riyals?\b|\bQAR\b|[وب]?(?:ال)?ريال(?:ات)? (?:ال)?قطري(?:ة)?/gi;
/** Doha, Qatar (and "Qatari"), with Arabic proclitics (و ف ب ك ل, ال), or a GCC-only promise. */
const PLACE = new RegExp(
  [
    "\\bDoha\\b",
    "\\bQatar(?:i)?\\b",
    `(?<![${AR_CHAR}])[وفبكل]{0,2}(?:ال|ل)?دوحة(?![${AR_CHAR}])`,
    `(?<![${AR_CHAR}])[وفبكل]{0,2}(?:ال)?قطر(?:ي|ية|يين|يون)?(?![${AR_CHAR}])`,
    "\\bGCC[- ]only\\b",
    "\\b(?:only )?(?:in|inside|within) the GCC\\b",
    "الخليج(?: العربي)? فقط",
  ].join("|"),
  "i",
);
/** A word that makes the sentence about where data is hosted or stored (Arabic without vowel marks). */
const HOSTING =
  /\bhost|\bstor(?:e|ed|es|age|ing)\b|\bkept\b|\bkeeps?\b|\blives?\b|\bstays?\b|\bresid(?:e|es|ed|ing|en)|\bhoused\b|\bheld\b|\bsaved\b|\bserved from\b|\bsits?\b|data cent|\bbackups?\b|ستضا|ستضي|خزن|خزين|احتياط|تبقى|يبقى|حفظ|محفوظ|توجد|يوجد/i;
/**
 * Phrases that put the place in the past or on the paused list: never an active claim. Each is a bound
 * phrase, never a single word that counts anywhere in the sentence: the paused-list words "paused due
 * to current circumstances", "was / were hosted, stored or kept", "before it" closing the sentence,
 * and the Arabic adverbs "سابقا" and "في السابق" (matched with the vowel marks dropped; never the
 * adjective "السابق / السابقة / السابقين", previous or former, nor "مسابقة", competition). Currencies
 * need no exemption: CURRENCY removes them first. "Before <date>", "archive", "retired", "no longer",
 * "previously" and a bare "paused" are not exemptions: "Before 31 December 2026, academy data is
 * stored in Doha, Qatar" is a claim. An exemption covers only its own clause.
 */
const NOT_ACTIVE = new RegExp(
  [
    "paused due to current circumstances",
    "متوقفة? بسبب الظروف (?:الحالية|الراهنة)",
    "\\b(?:was|were) (?:hosted|stored|kept)\\b",
    "\\bbefore it(?=\\s*(?:[).;,]|$))",
    `(?<![${AR_CHAR}])سابقا|في السابق(?![${AR_CHAR}])`,
  ].join("|"),
  "i",
);

/**
 * The sentences of `text` that claim Doha, Qatar or the GCC only as where data is hosted now. A
 * sentence ends at ". ! \n"; inside it a ";" "؛" "?" "؟" starts a new clause, but a question and its
 * answer, or two halves of a ";", stay one claim. An exemption covers only its own clause.
 */
export function activeGulfClaims(text) {
  return String(text)
    .split(/(?<=[.!])\s+|\n+/)
    .filter((sentence) => {
      const clauses = sentence
        .replace(AR_MARKS, "")
        .replace(CURRENCY, "")
        .split(/(?<=[;؛?؟])\s*/);
      const live = clauses.filter((c) => !NOT_ACTIVE.test(c));
      return live.some((c) => PLACE.test(c)) && live.some((c) => HOSTING.test(c));
    });
}

/** Every string inside `value`, with a path for the message. */
function* strings(value, path = "") {
  if (typeof value === "string") yield [path, value];
  else if (Array.isArray(value))
    for (const [i, v] of value.entries()) yield* strings(v, `${path}[${i}]`);
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      yield [`${path}.${k}#key`, k];
      yield* strings(v, `${path}.${k}`);
    }
}

/**
 * Lines waiting for a CTO decision. Empty since wave e3: the academy AI notice's To-whom line, the last
 * one, names Milan, Italy, for now, with a new AI_NOTICE_VERSION (CTO ruling of 3 Dec 2026). Nothing may
 * join it.
 */
const PENDING_CTO = new Set([]);

/** The claims in `source` (a value walked string by string), as "source:path: sentence". */
function claimsIn(source, value) {
  const out = [];
  for (const [path, text] of strings(value))
    for (const s of activeGulfClaims(text)) out.push(`${source}:${path}: ${s.slice(0, 160)}`);
  return out;
}

/** The en and ar catalogue files: `assets/lang/{en,ar}.json` and `assets/lang/{en,ar}/*.json`. */
function catalogueFiles() {
  const roots = [
    "packages/figentra/i18n/assets/lang",
    "packages/academorix/domain/assets/lang",
    ...readdirSync(join(REPO, "apps/academorix"))
      .map((app) => `apps/academorix/${app}/assets/lang`)
      .filter((d) => existsSync(join(REPO, d))),
  ];
  const out = [];
  for (const root of roots)
    for (const locale of ["en", "ar"]) {
      if (existsSync(join(REPO, root, `${locale}.json`))) out.push(`${root}/${locale}.json`);
      const dir = join(REPO, root, locale);
      if (existsSync(dir))
        for (const f of readdirSync(dir).filter((n) => n.endsWith(".json")))
          out.push(`${root}/${locale}/${f}`);
    }
  return out;
}

const readRepo = (p) => readFileSync(join(REPO, p), "utf8");

describe("the rule itself", () => {
  it("finds an active Doha, Qatar or GCC-only hosting claim in English and Arabic", () => {
    for (const s of [
      "Your data is hosted on Google Cloud in Doha, Qatar.",
      "Academy data is stored in Qatar (Doha).",
      "Records, files and backups stay in the GCC only.",
      "The Academy's data is hosted in the GCC only, in one of three locations.",
      "تُستضاف بياناتك على Google Cloud في الدوحة، قطر.",
      // Common words that once bypassed the rule ("until", "earlier", and "قبل" inside "مستقبل"):
      "Records are stored in Doha, Qatar, until you close your account.",
      "Your data is hosted in Doha, Qatar, and kept until you delete it.",
      "تُخزَّن بياناتك في الدوحة، قطر، ويمكنك طلب نسخة منها في المستقبل.",
      "Backups are made earlier each night and stored in Doha.",
      // "سابق" inside "مسابقات" (competitions), "before" as a plain word, and the dropped exemptions
      // "archive", "retired", "no longer" and "previously":
      "تُخزَّن بيانات المسابقات في الدوحة، قطر.",
      "تُستضاف بيانات مسابقات أكاديميتك في الدوحة، قطر.",
      "Your data is stored in Doha, Qatar, before it is shared with anyone.",
      "Invoices are stored in Doha, Qatar, the day before each payment is due.",
      "Archived seasons are stored in Doha, Qatar.",
      "Retired players' records are kept in Doha, Qatar.",
      "Your data is hosted in Doha, Qatar, and no longer leaves the country.",
      "Previously paid invoices are stored in Doha.",
      // Round 3: single words that once counted anywhere in the sentence ("السابق" as an adjective,
      // "Qatari", "riyal", "ريال", a bare "paused" or "متوقف", "before <date>", "was hosted" in another
      // clause) and a ";" that did not split the sentence:
      "تُخزَّن بيانات اللاعبين السابقين في الدوحة، قطر.",
      "تُخزَّن بيانات المواسم السابقة في الدوحة، قطر.",
      "Fees are in Qatari riyals and your data is stored in Doha, Qatar.",
      "الأسعار بالريال القطري، وبياناتك مخزّنة في الدوحة، قطر.",
      "Prices in QAR; your data is hosted in Doha, Qatar.",
      "Your data stays in Doha, Qatar, even while your plan is paused.",
      "بياناتك مخزّنة في الدوحة، قطر، والخدمة غير متوقفة أبدًا.",
      "Before 31 December 2026, academy data is stored in Doha, Qatar.",
      "Your data will be stored in Doha, Qatar before 2027.",
      "Your old site was hosted elsewhere; academy data is now stored in Doha, Qatar.",
      // e3 fix round 1: "Qatari" as an adjective (only the currency phrase is removed), a ";" or "?"
      // between the hosting word and the place, Arabic proclitics and vowel marks, and more hosting verbs:
      "Academy data is hosted in Qatari data centres.",
      "Academy data is stored on Qatari servers for now.",
      "تُستضاف بياناتك في مراكز بيانات قطرية.",
      "Academy data is stored in one place; that place is Doha, Qatar.",
      "Where is academy data stored? Doha, Qatar.",
      "أين تُخزَّن البيانات؟ في الدوحة، قطر.",
      "تُستضاف البيانات في مكان واحد؛ الدوحة، قطر.",
      "تُستضاف بياناتك بالدوحة.",
      "تُستضاف بياناتك بقطر حالياً.",
      "تُستضاف بياناتك في الدَّوحة، قَطَر.",
      "Academy data resides in Doha, Qatar.",
      "Academy data is housed in Doha, Qatar.",
      "Academy data is held in Doha, Qatar.",
      "Academy data is saved in Doha, Qatar.",
      "Academy pages are served from Doha, Qatar.",
      "نستضيف بياناتك في الدوحة، قطر.",
      "يُحفظ سجل أكاديميتك في الدوحة، قطر.",
      "تُخزن بياناتك في الدوحة، قطر.",
      "توجد بياناتك في الدوحة، قطر.",
    ])
      assert.equal(activeGulfClaims(s).length, 1, s);
  });

  it("lets the past, the paused list and currencies through", () => {
    for (const s of [
      "Academy data is hosted on Amazon Web Services in Milan, Italy, for now (Google Cloud in Doha, Qatar before it).",
      "Bahrain: paused due to current circumstances.",
      "Prices in Qatari riyals (QAR), stored with each invoice.",
      "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman.",
      "Until 3 December 2026, academy data was hosted on Google Cloud in Doha, Qatar.",
      "Before 3 December 2026, academy data was stored in Doha, Qatar.",
      "كانت البيانات مستضافة سابقًا في الدوحة، قطر.",
    ])
      assert.deepEqual(activeGulfClaims(s), [], s);
  });
});

describe("no public text names Doha, Qatar or the GCC only as where data is hosted now", () => {
  it("the help corpus sources and the generated corpus", () => {
    const found = CORPUS_SOURCES.flatMap((docs, i) => claimsIn(`corpus-source-${i}`, docs));
    const gen = readRepo(
      "services/academorix/assistant/src/modules/assistant/generated/public-help-corpus.ts",
    );
    const m = gen.match(/export const PUBLIC_HELP_CORPUS = ("(?:[^"\\]|\\.)*");/);
    assert.ok(m, "the generated corpus string");
    found.push(...claimsIn("public-help-corpus.ts", JSON.parse(m[1])));
    assert.deepEqual(found, []);
  });

  it("residency.json (generated from the processor registry and the region model)", () => {
    const json = JSON.parse(readRepo("apps/academorix/docs/src/internal/api/residency.json"));
    assert.deepEqual(claimsIn("residency.json", json), []);
  });

  it("every served landing document, the site settings and the ar and ru dictionaries", () => {
    const found = [
      ...claimsIn("LOCAL_DOCS", LOCAL_DOCS),
      ...claimsIn("LOCAL_SITE_SETTINGS", LOCAL_SITE_SETTINGS),
      ...claimsIn("AR", AR.strings),
      ...claimsIn("RU", RU.strings),
      ...claimsIn(
        "public/i18n/ar.json",
        JSON.parse(readFileSync(join(WEB, "public/i18n/ar.json"), "utf8")),
      ),
    ];
    // /trust and /trust/data-residency are in the scan: the trust pages are served documents
    for (const slug of ["trust", "data-residency"])
      assert.ok(
        LOCAL_DOCS.page.some((d) => d.slug === slug),
        slug,
      );
    assert.deepEqual(found, []);
  });

  it("the en and ar catalogues, with no line waiting for the CTO", () => {
    const files = catalogueFiles();
    assert.ok(files.includes("packages/figentra/i18n/assets/lang/ar.json"));
    assert.ok(files.includes("packages/academorix/domain/assets/lang/en/residency.json"));
    const found = files.flatMap((f) => claimsIn(f, JSON.parse(readRepo(f))));
    const pending = found.filter((c) => PENDING_CTO.has(c.split(": ")[0]));
    const rest = found.filter((c) => !PENDING_CTO.has(c.split(": ")[0]));
    assert.deepEqual(rest, []);
    // each pending line is still there: when it is fixed, remove it from PENDING_CTO
    assert.deepEqual(
      [...new Set(pending.map((c) => c.split(": ")[0]))].sort(),
      [...PENDING_CTO].sort(),
    );
  });

  it("the paused list names the Gulf locations as paused, and no Doha", () => {
    for (const locale of ["en", "ar"]) {
      const words = readRepo(`packages/academorix/domain/assets/lang/${locale}/residency.json`);
      assert.doesNotMatch(words, /Doha|Qatar(?!i)|الدوحة/, locale);
    }
  });
});

describe("no map draws its stored-data point at Doha", () => {
  it("the /trust/data-residency hero and the /trust residency map", async () => {
    const { PIN_GEO } = await import("../../src/components/land/sections/trust/hero-geo.ts");
    const { GEO, HOSTING_PLACES } = await import("../../src/components/land/sections/trust/geo.ts");
    // the hero's old Doha point (177.2, 43.4 of 235 × 80), just west of its UAE point
    for (const [key, status] of Object.entries(HOSTING_PLACES)) {
      if (status !== "live") continue;
      const p = PIN_GEO[key];
      assert.ok(Math.hypot(p.x - 177.2, p.y - 43.4) > 20, `hero ${key} at Doha`);
      // the site map's Doha sits about 11 units west of its UAE point (873.6, 345)
      assert.ok(Math.hypot(GEO[key].x - 862.4, GEO[key].y - 343) > 100, `map ${key} at Doha`);
    }
  });

  it("the /ai safety step", async () => {
    const { L, PLACES } = await import("../../src/components/land/sections/ai/formations.ts");
    const M = L.safety.map;
    const cell = M.w / 140;
    const doha = { x: M.x0 + ((51.53 + 130) / 2) * cell, y: M.y0 + ((62 - 25.29) / 2) * cell };
    assert.ok(Math.hypot(PLACES.home.x - doha.x, PLACES.home.y - doha.y) > 0.1, "home at Doha");
  });

  it("the home data band's live shot and the company map", async () => {
    const { HOSTING_SWAPS } = await import("../../src/components/land/kit/live-shot-hosting.ts");
    const drawn = HOSTING_SWAPS["home/data-map"].map(([, to]) => to).join("\n");
    // the board's Doha pin: 18.5 units west of the UAE, 856 × 345 (458 px)
    assert.doesNotMatch(drawn, /M85\d 345|left: 458px; top: 168px|Doha|Qatar/);
    const G = await import("../../src/components/land/sections/company/flight-geo.ts");
    assert.ok(
      Math.hypot(G.MILAN.x - G.DUBAI.x, G.MILAN.y - G.DUBAI.y) > 100,
      "company map at Doha",
    );
  });
});

/** The string literals of a TypeScript or JSON source, decoded (double-quoted only). */
function literals(src) {
  return [...src.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => {
    try {
      return JSON.parse(`"${m[1]}"`);
    } catch {
      return m[1];
    }
  });
}

/** A sentence that says data is hosted or stored in the UAE, the Emirates or the GCC alone. */
const UAE_ONLY =
  /\b(?:in|inside|within) (?:the )?(?:UAE|United Arab Emirates)\b(?! (?:and|or|,))|\bstays? in the (?:UAE|GCC|Gulf)\b|في (?:دولة )?الإمارات(?: العربية المتحدة)?(?! (?:و|أو))/i;

describe("wave e3: the academy AI notice names Milan, Italy, for now, with a new version", () => {
  const KEY = "console.assistant.notice.to";
  const flat = (locale) =>
    JSON.parse(readRepo(`packages/figentra/i18n/assets/lang/${locale}.json`));

  it("the To-whom line names no Doha or Qatar, in English and Arabic, and says where the data is now", () => {
    const en = flat("en")[KEY];
    const ar = flat("ar")[KEY];
    assert.deepEqual(activeGulfClaims(en), []);
    assert.deepEqual(activeGulfClaims(ar), []);
    assert.doesNotMatch(en, /Doha|Qatar(?!i)|Google Cloud|outside/i);
    assert.doesNotMatch(ar, /الدوحة|قطر|Google Cloud|خارج/);
    assert.match(en, /hosted on Amazon Web Services in Milan, Italy, for now\./);
    // Signed row 8, verbatim (RULING-e5 items 2(b) and 6).
    assert.match(
      en,
      /^To whom: The data itself is hosted on Amazon Web Services in Milan, Italy, for now\. /,
    );
    assert.match(
      ar,
      /^إلى من: وتُستضاف البيانات نفسها حالياً على Amazon Web Services في ميلانو، إيطاليا\. /,
    );
  });

  it("no catalogue holds an academy AI notice line naming Doha or Qatar", () => {
    const found = catalogueFiles().flatMap((f) => {
      const c = JSON.parse(readRepo(f));
      return Object.entries(c)
        .filter(([k, v]) => k.startsWith("console.assistant.notice.") && typeof v === "string")
        .filter(([, v]) => /Doha|Qatar(?!i)|الدوحة|قطر/.test(v))
        .map(([k]) => `${f}:${k}`);
    });
    assert.deepEqual(found, []);
  });

  it("AI_NOTICE_VERSION moved past 2026-11-30.1, and AI runs only on the current version", () => {
    const src = readRepo("packages/academorix/domain/src/core/assistant/assistant.ts");
    const m = src.match(/^export const AI_NOTICE_VERSION = "(\d{4}-\d{2}-\d{2})\.(\d+)";/m);
    assert.ok(m, "the AI_NOTICE_VERSION line");
    assert.ok(m[1] > "2026-11-30", `a later version than 2026-11-30.1: ${m[1]}.${m[2]}`);
    assert.match(src, /\/\/ 2026-12-03\.1 \(ACA-3137/);
    // The re-accept gate (addendum decision D3): an acceptance of any other version reads as AI off
    // and as "notice outdated" (pinned by services/platform/ai .../__tests__/notice-bump.test.ts).
    const gate = readRepo("services/platform/ai/src/modules/ai/actions/settings-read.action.ts");
    assert.match(
      gate,
      /aiRuns = \(c: AiConfig\): boolean => c\.enabled && c\.noticeAccepted === AI_NOTICE_VERSION;/,
    );
    assert.match(
      gate,
      /c\.enabled && !!c\.noticeAccepted && c\.noticeAccepted !== AI_NOTICE_VERSION/,
    );
    const bump = readRepo("services/platform/ai/src/modules/ai/__tests__/notice-bump.test.ts");
    assert.match(bump, /const PREVIOUS = "2026-11-30\.1";/);
  });
});

describe("wave e3: the family consent's processing point keeps the video-analysis clause omitted (F5 row 5)", () => {
  it("every catalogue's processing point names AI features only, with no {place} and no [CTO] note", () => {
    const KEY = "familyConsent.point.processing.body";
    const roots = [
      "packages/figentra/i18n/assets/lang",
      ...readdirSync(join(REPO, "apps/academorix"))
        .map((app) => `apps/academorix/${app}/assets/lang`)
        .filter((d) => existsSync(join(REPO, d))),
    ];
    const carried = [];
    for (const root of roots)
      for (const f of readdirSync(join(REPO, root)).filter((n) => n.endsWith(".json"))) {
        const v = JSON.parse(readRepo(`${root}/${f}`))[KEY];
        if (typeof v !== "string") continue;
        carried.push(`${root}/${f}`);
        assert.doesNotMatch(v, /\{place\}|\[|CTO|video|vidéo|vídeo|فيديو|видео/i, `${root}/${f}`);
      }
    assert.ok(carried.includes("packages/figentra/i18n/assets/lang/en.json"));
    assert.ok(carried.includes("packages/figentra/i18n/assets/lang/ar.json"));
    const en = JSON.parse(readRepo("packages/figentra/i18n/assets/lang/en.json"))[KEY];
    assert.equal(
      en,
      "Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic). Only the results are kept, and they're stored with the rest of your data.",
    );
  });
});

describe("wave e3: legal v1.0.5 ships without the Doha sentence", () => {
  const DIR = "apps/academorix/docs/src/internal/policies/legal/v1.0.5";
  const FILES = ["privacy", "dpa", "terms"].flatMap((k) => [`${k}.en.md`, `${k}.ar.md`]);

  it("no v1.0.5 text names Doha, Qatar or the Google Cloud region, or deletes anything there", () => {
    for (const f of FILES) {
      const text = readRepo(`${DIR}/${f}`);
      assert.doesNotMatch(text, /Doha|Qatar(?!i)|الدوحة|قطر|me-central1\b|\{move date\}/, f);
      assert.deepEqual(activeGulfClaims(text), [], f);
    }
  });

  it("the location list is dated 3 December 2026 and Saudi Arabia is paused with no region code", () => {
    for (const k of ["privacy", "dpa"]) {
      const en = readRepo(`${DIR}/${k}.en.md`);
      const ar = readRepo(`${DIR}/${k}.ar.md`);
      assert.match(en, /On 3 December 2026, the locations and their status are:/, k);
      // Arabic-Indic digits, as the signed Arabic text writes its numbers (wave e5).
      assert.match(ar, /وفي ٣ ديسمبر ٢٠٢٦، كانت المواقع وحالاتها كما يلي:/, k);
      assert.doesNotMatch(ar, /[0-9] ديسمبر|ديسمبر [0-9]/, k);
      assert.match(en, /^- Kingdom of Saudi Arabia — Paused due to current circumstances\.$/m, k);
      assert.match(ar, /^- المملكة العربية السعودية — متوقّف بسبب الظروف الراهنة\.$/m, k);
      assert.doesNotMatch(en, /KSA region|\[KSA/, k);
      assert.match(
        en,
        /^- European Union: Milan, Italy \(AWS region eu-south-1\) — Active \(temporary\)\.$/m,
        k,
      );
    }
  });
});

describe("wave e3 cutover (a): a new academy website's seeded policies name no Doha, Qatar or UAE-only hosting", () => {
  const SOURCES = [
    "services/academorix/marketing/src/modules/site/functions/site-policy-seed.function.ts",
    "services/academorix/marketing/src/database/seeders/site-policy-templates.json",
    "services/platform/tenancy/src/modules/tenancy/functions/policy-templates.function.ts",
  ];

  it("no seeded policy sentence claims Doha, Qatar, the GCC only or the UAE only as where data is kept", () => {
    const found = [];
    for (const f of SOURCES)
      for (const s of literals(readRepo(f)))
        for (const part of String(s).split(/(?<=[.!?؟؛;])\s+|\n+/)) {
          if (activeGulfClaims(part).length) found.push(`${f}: ${part.slice(0, 160)}`);
          else if (HOSTING.test(part.replace(AR_MARKS, "")) && UAE_ONLY.test(part))
            found.push(`${f}: ${part.slice(0, 160)}`);
        }
    assert.deepEqual(found, []);
  });

  it("the privacy template's 'Who else sees it' names Milan, for now, in English, Arabic and Russian", () => {
    const src = readRepo(SOURCES[0]);
    assert.match(src, /stores them in Italy \(Milan\) for now\./);
    assert.match(src, /حالياً في إيطاليا \(ميلانو\)\./);
    assert.match(src, /хранит их пока в Италии \(Милан\)\./);
  });

  it("the rule catches a UAE-only hosting sentence", () => {
    for (const s of [
      "Academorix stores your details in the UAE.",
      "Your data stays in the UAE.",
      "تُخزَّن بياناتك في الإمارات.",
      "تخزّنها أكاديموريكس في الإمارات.",
    ])
      assert.ok(HOSTING.test(s.replace(AR_MARKS, "")) && UAE_ONLY.test(s), s);
    assert.ok(!UAE_ONLY.test("Prices in the UAE and Saudi Arabia are in their own currency."));
  });
});

const { withRepoHostingWords } = await import(`${C}/legal-text.constant.ts`);

describe("wave e3 cutover (b): a hosting claim read from Sanity shows the repository's signed words", () => {
  const contact = LOCAL_DOCS.page.find((d) => d.slug === "contact");
  const facts = (doc) => doc.sections.find((s) => s._type === "companyFacts" && s.flight);

  it("the snapshot's Contact map says Milan, Italy", () => {
    assert.ok(contact, "the contact page");
    assert.equal(facts(contact).flight.doha, "Milan, Italy");
    assert.match(facts(contact).flight.mapHome, /Milan, Italy/);
  });

  it("a dataset document naming Doha at flight.doha and flight.mapHome shows the repository's words", () => {
    const dataset = structuredClone(contact);
    const f = facts(dataset);
    f.flight.doha = "Doha, Qatar";
    f.flight.mapHome =
      "Map from Doha, Qatar, where academy data is stored, to our office in Dubai.";
    f.flight.dubai = "Dubai (edited in Sanity)";
    const shown = withRepoHostingWords(dataset, contact, "page.contact");
    assert.equal(facts(shown).flight.doha, facts(contact).flight.doha);
    assert.equal(facts(shown).flight.mapHome, facts(contact).flight.mapHome);
    assert.doesNotMatch(JSON.stringify(facts(shown).flight), /Doha|Qatar/);
    // the dataset's other words stay the dataset's
    assert.equal(facts(shown).flight.dubai, "Dubai (edited in Sanity)");
    // the dataset copy itself is not changed
    assert.equal(f.flight.doha, "Doha, Qatar");
  });

  it("an Arabic dataset value at those fields, or any line naming Doha, shows the repository's", () => {
    const repoAr = structuredClone(contact);
    facts(repoAr).flight.doha = "ميلانو، إيطاليا";
    const dataset = structuredClone(contact);
    facts(dataset).flight.doha = "الدوحة، قطر";
    facts(dataset).items[0].body = "Academy data is stored on Google Cloud in Doha, Qatar.";
    const shown = withRepoHostingWords(dataset, repoAr, "page.contact");
    assert.equal(facts(shown).flight.doha, "ميلانو، إيطاليا");
    assert.equal(facts(shown).items[0].body, facts(contact).items[0].body);
    assert.deepEqual(claimsIn("shown", shown), []);
  });

  it("every content read path puts the repository's hosting words over the dataset's", () => {
    const src = readFileSync(join(WEB, "src/constants/marketing/content/index.ts"), "utf8");
    // getAllEn, getPageEn, getPage (a translation) and getAll (a translation); then the site settings
    assert.equal(src.match(/repoHosting\(/g)?.length, 4, "the four repoHosting( call sites");
    assert.match(src, /\.map\(\(d\) =>\s*repoHosting\(d\),?\s*\)/);
    assert.match(src, /if \(res\.doc\) return repoHosting\(guarded<T>/);
    assert.match(src, /const signed = await repoHosting\(own, locale\);/);
    assert.match(src, /own \? await repoHosting\(own, locale\)/);
    assert.match(
      src,
      /const settings = withRepoHostingWords\(\s*withLegalEnglish\(localized, english, SITE_SETTINGS_ROOT, locale\),\s*await draft\(LOCAL_SITE_SETTINGS, locale\),\s*SITE_SETTINGS_ROOT,\s*\);/,
    );
  });
});

/**
 * Wave e4 (CTO, 3 Dec 2026): from legal v1.0.5 on, hosting is described only as the owner-signed
 * interim EU hosting package does (Amazon Web Services, one location at a time, Milan, Italy, for now).
 * A sentence that names Google Cloud, GCP or a Google Cloud project AND a hosting, deploy or run word is
 * a claim, in English and Arabic (Latin or Arabic script), with no exemption: a past "was hosted on
 * Google Cloud" fails as well. "Google (Firebase Cloud Messaging)", "Google Analytics 4" and
 * "Google Ads" name no Google Cloud and pass.
 */
const GOOGLE_CLOUD = new RegExp(
  [
    "\\bGoogle Cloud\\b",
    "\\bGCP\\b",
    `(?<![${AR_CHAR}])[وفبكل]{0,2}(?:جوجل|غوغل|قوقل|جوجول) ?كلاود(?![${AR_CHAR}])`,
  ].join("|"),
  "i",
);
/** A hosting word (HOSTING) or a word that puts the application, a project or a region on that cloud. */
const CLOUD_HOSTING = new RegExp(
  [
    HOSTING.source,
    "\\bdeploy",
    "\\bprovision",
    "\\bruns?\\b",
    "\\brunning\\b",
    "\\bprojects?\\b",
    "\\bregions?\\b",
    "\\binfrastructure\\b",
    "نشر",
    "جهز",
    "تجهيز",
    "شغل",
    "تشغيل",
    "يعمل",
    "تعمل",
    "مشروع",
    "منطقة",
    "بنية",
  ].join("|"),
  "i",
);

/**
 * The sentences of `text` that name Google Cloud, GCP or a Google Cloud project as where the
 * application or its data is hosted, deployed or run (Arabic vowel marks dropped first).
 */
export function googleCloudHostingClaims(text) {
  return String(text)
    .split(/(?<=[.!])\s+|\n+/)
    .filter((sentence) => {
      const s = sentence.replace(AR_MARKS, "");
      return GOOGLE_CLOUD.test(s) && CLOUD_HOSTING.test(s);
    });
}

describe("wave e4: legal v1.0.5 and later name no Google Cloud or GCP in a hosting sentence", () => {
  const ROOT = "apps/academorix/docs/src/internal/policies/legal";
  /** The frozen v2 records: older than v1.0.5 in time, kept byte for byte, never scanned. */
  const FROZEN_V2 = new Set(["v2.2", "v2.2.1"]);
  /** a >= b, for dotted versions ("1.0.5" >= "1.0.4"). */
  const atLeast = (a, b) => {
    const x = a.split(".").map(Number);
    const y = b.split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++)
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
    return true;
  };
  const scanned = () =>
    readdirSync(join(REPO, ROOT))
      .filter(
        (d) => /^v\d+(?:\.\d+)*$/.test(d) && !FROZEN_V2.has(d) && atLeast(d.slice(1), "1.0.5"),
      )
      .sort();

  it("the rule finds Google Cloud, GCP and a Google Cloud project in a hosting sentence, in English and Arabic", () => {
    for (const s of [
      "Encore Cloud — provisions and deploys the application into our Google Cloud project and receives tracing metadata.",
      "Academy data is hosted on Google Cloud in Milan, Italy.",
      "Academy data is kept in a Google Cloud project.",
      "Backups are stored in our GCP project.",
      "The application runs on Google Cloud Platform.",
      "The Service is deployed to GCP.",
      "Until 3 December 2026, academy data was hosted on Google Cloud.",
      "Encore Cloud — يُجهّز التطبيق وينشره في مشروعنا لدى Google Cloud، ويتلقى بيانات التتبّع الوصفية.",
      "تُستضاف بيانات الأكاديميات على Google Cloud.",
      "تُخزَّن النسخ الاحتياطية في مشروعنا لدى GCP.",
      "تُستضاف بياناتك على جوجل كلاود.",
      "يعمل التطبيق على غوغل كلاود.",
      "كانت البيانات مستضافة سابقًا لدى Google Cloud.",
    ])
      assert.equal(googleCloudHostingClaims(s).length, 1, s);
  });

  it("lets Google's push, analytics and advertising lines and the reworded Encore Cloud line through", () => {
    for (const s of [
      "Google (Firebase Cloud Messaging) — delivery of push notifications to Android devices, through Expo. It receives the device token and the notification text.",
      "Google Analytics 4 — website analytics on academorix.com only, only with consent. No academy data.",
      "advertising tags on the website (Meta Pixel and Google Ads) run only after you say yes.",
      "Encore Cloud — provisions and deploys the application and receives tracing metadata. It stores no academy data.",
      "Encore Cloud — يُجهّز التطبيق وينشره، ويتلقى بيانات التتبّع الوصفية. ولا يخزّن أي بيانات للأكاديميات.",
      "Encore Cloud — provides build and deployment tooling. It stores no academy data.",
      "Encore Cloud — يوفّر أدوات البناء والنشر. ولا يخزّن أي بيانات للأكاديميات.",
      "Google (Firebase Cloud Messaging) — إرسال الإشعارات الفورية إلى أجهزة أندرويد عبر Expo.",
      "Academy data is hosted with Amazon Web Services. For now it is in Milan, Italy.",
    ])
      assert.deepEqual(googleCloudHostingClaims(s), [], s);
  });

  it("every text of v1.0.5 and later, and the generated modules the site serves, holds no such sentence", () => {
    const versions = scanned();
    assert.ok(versions.includes("v1.0.5"), "v1.0.5 is scanned");
    assert.ok(!versions.includes("v1.0.4"), "v1.0.4 is a frozen record");
    const found = [];
    for (const v of versions)
      for (const f of readdirSync(join(REPO, ROOT, v)).filter((n) => n.endsWith(".md")))
        for (const s of googleCloudHostingClaims(readRepo(`${ROOT}/${v}/${f}`)))
          found.push(`${v}/${f}: ${s.slice(0, 160)}`);
    for (const g of [
      "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts",
      "apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts",
    ])
      for (const s of literals(readRepo(g)))
        for (const c of googleCloudHostingClaims(s)) found.push(`${g}: ${c.slice(0, 160)}`);
    assert.deepEqual(found, []);
  });

  it("v1.0.5 keeps the Encore Cloud line with no hosting place and no tracing (wave e5), and names no Google Cloud or GCP at all", () => {
    const DIR = `${ROOT}/v1.0.5`;
    for (const f of readdirSync(join(REPO, DIR)).filter((n) => n.endsWith(".md")))
      assert.doesNotMatch(readRepo(`${DIR}/${f}`), /Google Cloud|\bGCP\b|جوجل كلاود|غوغل كلاود/i, f);
    for (const k of ["privacy", "dpa"]) {
      assert.match(
        readRepo(`${DIR}/${k}.en.md`),
        /^- Encore Cloud — provides build and deployment tooling\. It stores no academy data\.$/m,
        k,
      );
      assert.match(
        readRepo(`${DIR}/${k}.ar.md`),
        /^- Encore Cloud — يوفّر أدوات البناء والنشر\. ولا يخزّن أي بيانات للأكاديميات\.$/m,
        k,
      );
      // CTO, 3 Dec 2026 (RULING-e5 item 5): the Milan production sends Encore Cloud no tracing metadata.
      assert.doesNotMatch(readRepo(`${DIR}/${k}.en.md`), /tracing metadata/i, k);
      assert.doesNotMatch(readRepo(`${DIR}/${k}.ar.md`), /بيانات التتبّع/, k);
    }
  });
});

const ABOUT = await import(`${C}/about-paragraph.constant.ts`);

/**
 * Wave e5 (Lukas's wording check against the owner-signed package, CTO ruling RULING-e5, 3 Dec 2026):
 * what e5 took out or put back word for word cannot come back.
 * - legal v1.0.5 Terms section 12 carries the signed 72-hour forced-move sentences (en + ar), and no
 *   record says the former project "is kept as an archive";
 * - no public text keeps the single-exception claim ("AI processing in the EU or US is the one
 *   exception"): signed row 11 puts Cloudflare worldwide, so the signed rows name the places instead;
 * - every short "Hosted in Milan, Italy" label says "for now" (en, ar «حالياً», ru «пока»);
 * - the website, demo and founding forms name no storage place (CTO ruling item 3: not academy data);
 * - the ops lines, the processor register and residency.json name no Doha, no me-central1 and no
 *   europe-west4 GPU row (Google Cloud is retired);
 * - the help article says the signed move and processing sentences; the interim Arabic note is «(مؤقتاً)»;
 * - each derived catalogue line carries its nearest signed sentence verbatim until the owner signs the
 *   rewording (RULING-e5 item 2(b)), and the rewordings themselves are not shipped;
 * - the Sanity override also puts the repository's words over a dataset line with the single-exception
 *   claim or an Italy claim.
 */
describe("wave e5: the signed words stay, and what e5 removed cannot come back", () => {
  const LEGAL = "apps/academorix/docs/src/internal/policies/legal";
  const flat = (locale) =>
    JSON.parse(readRepo(`packages/figentra/i18n/assets/lang/${locale}.json`));
  /** Every served English, Arabic and Russian string of the landing site (keys and values). */
  const served = () => [
    ...strings(LOCAL_DOCS, "LOCAL_DOCS"),
    ...strings(LOCAL_SITE_SETTINGS, "LOCAL_SITE_SETTINGS"),
    ...strings(AR.strings, "AR"),
    ...strings(RU.strings, "RU"),
  ];

  it("Terms v1.0.5 section 12 says the signed 14-day and 72-hour sentences, in English and Arabic", () => {
    const en = readRepo(`${LEGAL}/v1.0.5/terms.en.md`);
    const ar = readRepo(`${LEGAL}/v1.0.5/terms.ar.md`);
    assert.ok(
      en.includes(
        "We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.",
      ),
    );
    assert.ok(
      ar.includes(
        "نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب.",
      ),
    );
    assert.doesNotMatch(en, /before we move your Customer Data/);
    assert.doesNotMatch(ar, /من نقل بيانات العميل الخاصة بك إلى منطقة استضافة أخرى/);
  });

  it("no record says the former project is kept as an archive", () => {
    for (const f of [`${LEGAL}/v1.0.5/CHANGES.md`, `${LEGAL}/interim-eu-hosting-2026-12-03.md`])
      assert.doesNotMatch(
        readRepo(f).replace(/\s+/g, " "),
        /kept as an archive|is kept as archive/i,
        f,
      );
  });

  it("no served string keeps the single-exception claim, in any of the three languages", () => {
    const ONE_EXCEPTION =
      /\bone exception\b|الاستثناء الوحيد|استثناء واحد|единственное исключение|одно исключение/i;
    const found = served()
      .filter(([, s]) => ONE_EXCEPTION.test(s))
      .map(([p, s]) => `${p}: ${s.slice(0, 120)}`);
    const { ABOUT_PARAGRAPH, ABOUT_PARAGRAPH_AR } = ABOUT;
    for (const s of [ABOUT_PARAGRAPH, ABOUT_PARAGRAPH_AR])
      if (ONE_EXCEPTION.test(s)) found.push(`ABOUT_PARAGRAPH: ${s.slice(0, 120)}`);
    for (const f of ["public/i18n/ar.json", "public/i18n/ru.json"]) {
      const { strings: dict } = JSON.parse(readFileSync(join(WEB, f), "utf8"));
      for (const [k, v] of Object.entries(dict))
        if (ONE_EXCEPTION.test(k) || ONE_EXCEPTION.test(v)) found.push(`${f}: ${k.slice(0, 120)}`);
    }
    assert.deepEqual(found, []);
  });

  it("every short Milan, Italy label says 'for now' (en), «حالياً» (ar) or «пока» (ru)", () => {
    const LABEL = {
      en: /^(?:Personal data |Your data is |Your data |Data )?(?:hosted |stored )?in Milan, Italy(?=$|[:.])/i,
      ar: /^(?:البيانات الشخصية |البيانات |بياناتك )?(?:مستضافة |مخزّنة |مخزنة )?في ميلانو، إيطاليا/,
      ru: /^(?:Персональные данные |Данные |Ваши данные |Личные данные )?(?:размещены |хранятся )?в Милане/i,
    };
    const found = served()
      .filter(([p]) => !/\.marks\b|MARKS|Mark$/i.test(p))
      .filter(([, s]) => LABEL.en.test(s) || LABEL.ar.test(s) || LABEL.ru.test(s))
      .map(([p, s]) => `${p}: ${s}`);
    assert.deepEqual(found, []);
    for (const s of [
      "Hosted in Milan, Italy",
      "Personal data hosted in Milan, Italy. See where each kind of data lives.",
      "Hosted in Milan, Italy: records, files, backups",
      "Data in Milan, Italy",
    ])
      assert.ok(LABEL.en.test(s), s);
    assert.ok(LABEL.ar.test("مستضافة في ميلانو، إيطاليا"));
    assert.ok(!LABEL.ar.test("مستضافة حالياً في ميلانو، إيطاليا"));
    assert.ok(LABEL.ru.test("Размещены в Милане (Италия)"));
    assert.ok(!LABEL.en.test("Hosted in Milan, Italy, for now"));
  });

  it("the website, demo and founding forms name no place where their entries are stored", () => {
    const REMOVED =
      /stored only (?:in )?(?:Italy|Milan)|forms pass through to storage|store them on Amazon Web Services|(?:message|request|application)[^.]{0,80}hosted on Amazon Web Services|Stored in Milan, Italy|Your demo details, on Amazon Web Services|لا تُخزَّن إلا|ونخزّنها على Amazon Web Services|(?:رسالتك|طلبكم|طلبك)[^.]{0,80}Amazon Web Services|хранятся только (?:в Италии|в Милане)|храним их в Amazon Web Services|(?:сообщение|заявка) размещается в Amazon Web Services|размещённой в Amazon Web Services/i;
    const found = served()
      .filter(([, s]) => REMOVED.test(s))
      .map(([p, s]) => `${p}: ${s.slice(0, 140)}`);
    assert.deepEqual(found, []);
  });

  it("the ops lines, the processor register and residency.json name no Doha, me-central1 or europe-west4", () => {
    for (const locale of ["en", "ar", "ru"]) {
      const offenders = Object.entries(flat(locale))
        .filter(([, v]) => typeof v === "string" && /\bDoha\b|الدوحة|Доха|\bme-central1\b/.test(v))
        .map(([k]) => k);
      assert.deepEqual(offenders, [], locale);
    }
    assert.equal(flat("en")["ops.video.runs.kind.blur"], "Face blur (Milan, waiting for capacity)");
    assert.equal(flat("ar")["ops.video.runs.kind.blur"], "تمويه الوجوه (ميلانو، بانتظار السعة)");
    const json = readRepo("apps/academorix/docs/src/internal/api/residency.json");
    assert.doesNotMatch(json, /europe-west4|Google Cloud|Netherlands|videoAnalysisWorker/);
    const register = readRepo("packages/academorix/domain/src/core/platform/processors.ts");
    assert.doesNotMatch(register, /europe-west4|key: "videoAnalysisWorker"/);
  });

  it("the help article says the signed move and processing sentences, and the interim Arabic note «(مؤقتاً)»", () => {
    const P = "apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored";
    const flatText = (f) => readRepo(f).replace(/\s+/g, " ");
    const en = flatText(`${P}.mdx`);
    const ar = flatText(`${P}.ar.mdx`);
    for (const s of [
      "Some features also process data in other places: AI features in Sweden (Amazon Bedrock) and the United States (Anthropic).",
      "If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.",
    ])
      assert.ok(en.includes(s), s);
    for (const s of [
      "تعالج بعض الميزات البيانات في أماكن أخرى أيضاً: ميزات الذكاء الاصطناعي في السويد (Amazon Bedrock) والولايات المتحدة (Anthropic).",
      "وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب.",
    ])
      assert.ok(ar.includes(s), s);
    assert.doesNotMatch(en, /if an outage forces it|AI and video processing/i);
    assert.doesNotMatch(ar, /ومعالجة الفيديو في الاتحاد الأوروبي أو الولايات المتحدة/);
    const regions = readRepo("packages/academorix/domain/src/core/platform/data-regions.ts");
    assert.match(regions, /"البيانات مخزّنة في ميلانو، إيطاليا \(مؤقتاً\)"/);
    assert.doesNotMatch(regions, /مؤقتًا/);
  });

  it("each derived line carries its nearest signed sentence verbatim; the unsigned rewordings are gone", () => {
    const en = flat("en");
    const ar = flat("ar");
    const ROW1_EN =
      "Video is hosted on Amazon Web Services in Milan, Italy, for now. It returns to the Gulf when service there resumes.";
    const ROW1_AR =
      "يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويعود إلى الخليج حين تُستأنف الخدمة فيه.";
    const ROW8_EN = "The data itself is hosted on Amazon Web Services in Milan, Italy, for now.";
    const ROW8_AR = "وتُستضاف البيانات نفسها حالياً على Amazon Web Services في ميلانو، إيطاليا.";
    const SIGNED = {
      "console.assistant.notice.to": [ROW8_EN, ROW8_AR],
      "mobile.safety.consentKind.ai.descriptionSelf": [ROW8_EN, ROW8_AR],
      "console.video.processedIn.body": [ROW1_EN, ROW1_AR],
      "mobile.video.processedIn.body": [ROW1_EN, ROW1_AR],
      "console.video.highlights.privacyNote": [ROW1_EN, ROW1_AR],
      "console.trialVideo.uploadHelp": [
        "Video is hosted on Amazon Web Services in Milan, Italy, for now, and raw video is deleted 30 days after upload.",
        "يُستضاف الفيديو حالياً على Amazon Web Services في ميلانو، إيطاليا، ويُحذف الفيديو الخام بعد ٣٠ يوماً من رفعه.",
      ],
      "console.settings.privacy.regionHelper": [
        "Your data is stored in Milan, Italy, for now. It returns to the Gulf when service there resumes.",
        "تُخزَّن بياناتك حالياً في ميلانو، إيطاليا، وتعود إلى الخليج حين تُستأنف الخدمة فيه.",
      ],
    };
    for (const [key, [e, a]] of Object.entries(SIGNED)) {
      assert.ok(String(en[key]).includes(e), `en ${key}`);
      assert.ok(String(ar[key]).includes(a), `ar ${key}`);
    }
    // The e1-e4 rewordings, listed for the owner's signature, are not shipped meanwhile.
    const REWORDED = [
      /To whom: your data is hosted/,
      /إلى من: تُستضاف بياناتك/,
      /Your data itself is hosted/,
      /وتُستضاف بياناتك نفسها/,
      /The video stays stored in Milan/,
      /يبقى الفيديو مخزّنًا حالياً/,
      /private storage hosted on Amazon Web Services/,
      /تخزين خاص مُستضاف حالياً/,
      /private match video, hosted on/,
      /فيديو المباراة الخاص المُستضاف حالياً/,
      /including backups, is hosted in Milan/,
      /بما فيها النسخ الاحتياطية، حالياً في ميلانو/,
    ];
    for (const key of Object.keys(SIGNED))
      for (const re of REWORDED) {
        assert.doesNotMatch(String(en[key]), re, `en ${key}`);
        assert.doesNotMatch(String(ar[key]), re, `ar ${key}`);
      }
  });

  it("the Sanity override puts the repository's words over a single-exception or Italy line", () => {
    const contact = LOCAL_DOCS.page.find((d) => d.slug === "contact");
    const facts = (doc) => doc.sections.find((s) => s._type === "companyFacts" && s.flight);
    const repoBody = facts(contact).items[0].body;
    for (const planted of [
      "Records, files and backups. AI processing in the EU or US is the one exception.",
      "Entries pass through the edge and are stored only in Italy (Milan).",
      "السجلات والملفات والنسخ الاحتياطية. والاستثناء الوحيد هو معالجة الذكاء الاصطناعي.",
      "Academy data is stored on GCP.",
    ]) {
      const dataset = structuredClone(contact);
      facts(dataset).items[0].body = planted;
      const shown = withRepoHostingWords(dataset, contact, "page.contact");
      assert.equal(facts(shown).items[0].body, repoBody, planted);
    }
  });
});
