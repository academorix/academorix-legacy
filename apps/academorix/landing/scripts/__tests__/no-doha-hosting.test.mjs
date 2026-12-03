/**
 * Guard (ACA-3137 wave e2): academy data is hosted on Amazon Web Services in Milan, Italy, for now
 * (legal v1.0.5 DPA §8, the owner-signed interim EU hosting package of 3 Dec 2026, FIG-88). No public
 * text, and no source a public text is built from, names Doha, Qatar or "GCC only" as where academy
 * data is hosted or stored now, and no map draws its stored-data point at Doha.
 *
 * Scanned, sentence by sentence (a sentence is a claim when it names the place AND a hosting word, and
 * puts it neither in the past, on hold nor in a currency):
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
 * Allowed: the region model's paused list (the UAE, Bahrain and Saudi Arabia "paused due to current
 * circumstances" in the `residency` namespace names no Doha); the frozen legal records (v1.0 to v1.0.4,
 * v2.2 and v2.2.1, in `legal-v1.generated.ts`, `legal-v22.generated.ts` and the docs legal folders) are
 * records and are not scanned. PENDING_CTO names the one catalogue line still waiting for a CTO decision;
 * it must still match (so a fix removes it here) and nothing may join it.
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
/** Doha, Qatar (never "Qatari", a currency) or a GCC-only promise, in English and Arabic. */
const PLACE = new RegExp(
  [
    "\\bDoha\\b",
    "\\bQatar\\b(?!i)",
    `(?<![${AR_CHAR}])(?:ال)?دوحة(?![${AR_CHAR}])`,
    `(?<![${AR_CHAR}])قطر(?![${AR_CHAR}])`,
    "\\bGCC[- ]only\\b",
    "\\b(?:only )?(?:in|inside|within) the GCC\\b",
    "الخليج(?: العربي)? فقط",
  ].join("|"),
  "i",
);
/** A word that makes the sentence about where data is hosted or stored. */
const HOSTING =
  /\bhost|\bstor(?:e|ed|es|age|ing)\b|\bkept\b|\bkeeps?\b|\blives?\b|\bstays?\b|data cent|\bbackups?\b|residen|يُستضاف|تُستضاف|مستضاف|استضاف|تخزين|مخزن|مخزّن|تُخزَّن|تخزَّن|احتياط|تبقى|يبقى|تُحفظ|محفوظ/i;
/**
 * Phrases that put the place in the past or on the paused list: never an active claim. Each is a bound
 * phrase, never a single word that counts anywhere in the sentence: the paused-list words "paused due
 * to current circumstances", "was / were hosted, stored or kept", "before it" closing the sentence,
 * and the Arabic adverbs "سابقًا" and "في السابق" (never the adjective "السابق / السابقة / السابقين",
 * previous or former, nor "مسابقة", competition). Currencies need no exemption: PLACE already skips
 * "Qatari". "Before <date>", "archive", "retired", "no longer", "previously" and a bare "paused" are
 * not exemptions: "Before 31 December 2026, academy data is stored in Doha, Qatar" is a claim.
 */
const NOT_ACTIVE = new RegExp(
  [
    "paused due to current circumstances",
    "متوقّفة? بسبب الظروف الحالية",
    "\\b(?:was|were) (?:hosted|stored|kept)\\b",
    "\\bbefore it(?=\\s*(?:[).;,]|$))",
    `(?<![${AR_CHAR}])(?:سابقًا|سابقا)|في السابق(?![${AR_CHAR}])`,
  ].join("|"),
  "i",
);

/** The sentences of `text` that claim Doha, Qatar or the GCC only as where data is hosted now. */
export function activeGulfClaims(text) {
  return String(text)
    .split(/(?<=[.!?؟؛;])\s+|\n+/)
    .filter((s) => PLACE.test(s) && HOSTING.test(s) && !NOT_ACTIVE.test(s));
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
 * Lines still waiting for a CTO decision (ACA-3137 e1 CTO points): the academy AI notice's To-whom line
 * names Google Cloud in Doha; rewording it needs a new AI_NOTICE_VERSION, which reads every academy's AI
 * as off until an owner accepts again. Exactly these; a fix removes them from this list.
 */
const PENDING_CTO = new Set([
  "packages/figentra/i18n/assets/lang/en.json:.console.assistant.notice.to",
  "packages/figentra/i18n/assets/lang/ar.json:.console.assistant.notice.to",
]);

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

  it("the en and ar catalogues, with only the lines waiting for the CTO", () => {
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
