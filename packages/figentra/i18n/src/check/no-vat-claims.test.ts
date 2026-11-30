/**
 * No "No VAT" claim in the product (ACA-2812). The VAT ruling (owner 29 Nov 2026, CTO 30 Nov 2026):
 *
 *   - Academorix's own prices to academies: "Prices exclude VAT; VAT is added where the law requires
 *     it." Short forms: "Prices exclude VAT", "..., excluding VAT".
 *   - To families: "What families pay is set by your academy and includes any VAT it charges."
 *   - The academy setting for an academy that does not charge VAT: "This academy does not charge
 *     VAT". One that does: "Prices include VAT".
 *   - Deposits: "Refundable deposit", with no VAT wording.
 *
 * A sentence saying that no VAT is charged (the English, Arabic and Russian forms in `NO_VAT_CLAIM`)
 * is a claim the ruling removes. This walk fails when one comes back in a catalogue, the academy
 * sites' word seed, code, content or docs. Facts that are not a price claim stay and trip nothing:
 * an unregistered academy's invoices "go out without VAT", an expense with no VAT, the "No VAT" tax
 * regime label, "Без НДС" (Russian for "excluding VAT").
 *
 * Two lists are not walked, each entry with its reason: `HISTORICAL` (records kept as written) and
 * `LANDING` (the marketing site and what is made from it: their VAT words are rewritten on the
 * landing chain, not on development, and some still carry the old claim there too; each entry says
 * what is left and `LANDING_OWNER` clears it).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** The repository root (this file is packages/figentra/i18n/src/check/). */
const ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

/** This file: it plants claims to prove the patterns, so the walk leaves it out. */
const SELF = "packages/figentra/i18n/src/check/no-vat-claims.test.ts";

/** Arabic diacritics (harakat, shadda, sukun, dagger alif) vary between writers; match without them. */
const bare = (s: string): string => s.replace(/[ً-ْٰ]/g, "");

/**
 * A sentence that says no VAT is charged, in English, Arabic or Russian. Matched on `bare` text. The
 * settled academy wording ("This academy does not charge VAT", "هذه الأكاديمية لا تتقاضى ضريبة القيمة
 * المضافة", "Эта академия не взимает НДС") trips none of them.
 */
const NO_VAT_CLAIM: readonly RegExp[] = [
  /\bno VAT (?:is )?charged\b/i,
  /\bVAT (?:is )?not (?:currently )?(?:charged|added)\b/i,
  /\b(?:prices?|fees?|plans?|add-ons?|subscriptions?)\b[^.\n]{0,40}\bcarr(?:y|ies) no VAT\b/i,
  /\bno VAT on (?:Academorix|our|any|its)\b/i,
  /\bVAT[- ]free\b/i,
  /\bfree of VAT\b/i,
  /\bVAT:\s*none\b/i,
  /НДС не (?:взимается|начисляется)/i,
  /Без НДС на цены/i,
  /بلا ضريبة/,
  /لا ضريبة قيمة مضافة/,
  /(?:لا|لن) تحتسب ضريبة/,
  /لا تفرض ضريبة/,
];

const claims = (text: string): boolean => {
  const t = bare(text);
  return NO_VAT_CLAIM.some((re) => re.test(t));
};

/**
 * Records kept as written, not walked (path prefix -> reason). A wording change in one of them is a
 * new record or version, never an edit of the old one.
 */
const HISTORICAL: Readonly<Record<string, string>> = {
  "docs/adr/": "architecture decision records: what was decided, as it was written then",
  "docs/history/": "dated launch and feedback records",
  "docs/archive/": "archived documents",
  "docs/reviews/": "dated translation-review sheets: the words as they were reviewed",
  "docs/review-packs/": "dated review packs: the screens' words as they were sent for review",
  "docs/legal/v1.0/": "a published legal version: a change is a new version",
  "docs/legal/v1.0.1/": "a published legal version: a change is a new version",
  "docs/legal/v2.2/": "a published legal version: a change is a new version",
  "docs/legal/pilot-agreement.md":
    "the pilot agreement v1.7, a contract text for signature: its VAT clause (4.5) changes only in a new version through the legal lane",
  "docs/runbooks/owner-decisions-": "the owner's dated decision logs",
};

/** File names that are records wherever they sit: change logs and decision logs. */
const HISTORICAL_NAMES: readonly RegExp[] = [
  /(?:^|\/)(?:CHANGES|CHANGELOG)[^/]*\.md$/i,
  /^docs\/.*decisions?[^/]*\.md$/i,
];

/**
 * Who clears what `LANDING` leaves (ACA-2812 follow-up): the landing chain's lane, on its own branch,
 * before or as the chain lands on development. Editing these paths on development would conflict
 * with the chain, whose rounds rewrite the same files.
 */
const LANDING_OWNER =
  "owner: the landing chain lane (recut/landing-chain-22d-r3 and its r4 rounds), ACA-2812 follow-up";

/**
 * The marketing site and what is made from it, not walked here (path prefix -> reason). On
 * development they still carry the old no-VAT words. The landing chain (recut/landing-chain-22d-r3,
 * dc4cc26583, and its r4 rounds) rewrites the page words to the ruling and walks them with its own
 * checks: apps/web `lib/marketing/always-wrong.ts` (`vat`) and `scripts/landing-truth-d6.test.mjs`,
 * apps/studio `scripts/seed-claims.test.ts`, apps/pitch `scripts/deck-values.test.mjs`. Those
 * checks do not reach everything: each reason names what still carries the claim on the chain's
 * tips, and `LANDING_OWNER` fixes it there.
 */
const LANDING: Readonly<Record<string, string>> = {
  "apps/web/": `the marketing site: the landing chain rewrites its page words and walks them, but on its tips two comments (components/land/sections/types.ts:35, components/land/util/pricing-data.ts:35), the raw live shot lib/marketing/live-shots/generated/pricing/apps-add-ons.ts (swapped only at render by components/land/kit/live-shot-claims.ts) and the old source keys in public/i18n/*.json still say no VAT is charged; ${LANDING_OWNER}`,
  "apps/studio/": `the landing's content studio: the landing chain's seed-claims test walks its seed; ${LANDING_OWNER}`,
  "apps/pitch/": `the pitch deck: the landing chain's deck-values test walks its content; ${LANDING_OWNER}`,
  "tests/e2e/landing/": `end-to-end tests of the marketing site: NOT yet rewritten; on development and on every landing tip pricing.spec.ts:553 still expects "No VAT charged on Academorix prices" (its test title at line 319 says "no VAT"); ${LANDING_OWNER}, together with the page words`,
  "services/insights/assistant/generated/public-help-corpus.ts": `generated by services/scripts/public-help-corpus-gen.ts from the marketing site's product, AI, pricing and safety pages, and NOT yet regenerated: on development and on every landing tip it still carries about 20 "No VAT charged" lines that the public Assistant answers with ("Is VAT included? No VAT charged: ..."); ${LANDING_OWNER}: run 'pnpm --filter @academorix/backend public-help-corpus:gen' once the landing words land and commit the file`,
};

const startsWithAny = (rel: string, prefixes: Readonly<Record<string, string>>): boolean =>
  Object.keys(prefixes).some((p) => rel.startsWith(p));

const notWalked = (rel: string): boolean =>
  rel === SELF ||
  startsWithAny(rel, HISTORICAL) ||
  HISTORICAL_NAMES.some((re) => re.test(rel)) ||
  startsWithAny(rel, LANDING);

/** The trees walked, plus the files at the repository root. */
const TREES = [
  "apps",
  "packages",
  "services",
  "docs",
  "tests",
  "tools",
  "ci",
  "infra",
  "workers",
  "integrations",
];
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".open-next",
  ".turbo",
  ".expo",
  ".output",
  ".vercel",
  ".wrangler",
  ".cache",
  "coverage",
  "Pods",
  ".git",
]);
const TEXT =
  /\.(?:[cm]?[jt]sx?|json|jsonc|md|mdx|csv|sql|html?|ya?ml|txt|toml|go|py|swift|kt|xml)$/i;
const MAX_BYTES = 16 * 1024 * 1024;

/** Every text file under `rel` (repo-relative, "/" separated), skipping build output. */
function walk(rel: string, out: string[]): void {
  for (const entry of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(child, out);
    } else if (entry.isFile() && TEXT.test(entry.name)) out.push(child);
  }
}

function textFiles(): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(ROOT, { withFileTypes: true }))
    if (entry.isFile() && TEXT.test(entry.name)) out.push(entry.name);
  for (const tree of TREES) if (existsSync(join(ROOT, tree))) walk(tree, out);
  return out;
}

/** The lines of `text` that carry a claim, as "path:line". */
function claimLines(rel: string, text: string): string[] {
  if (!claims(text)) return [];
  return text.split("\n").flatMap((line, i) => (claims(line) ? [`${rel}:${String(i + 1)}`] : []));
}

/** A JSON file's string values by key (other values dropped). */
function stringValues(path: string): Record<string, string> {
  const parsed: unknown = JSON.parse(readFileSync(join(ROOT, path), "utf8"));
  const out: Record<string, string> = {};
  if (parsed && typeof parsed === "object")
    for (const [key, value] of Object.entries(parsed))
      if (typeof value === "string") out[key] = value;
  return out;
}

const LOCALES_DIR = "packages/figentra/i18n/locales";
const catalogueFiles = (): string[] =>
  readdirSync(join(ROOT, LOCALES_DIR)).filter((f) => f.endsWith(".json"));

/** The academy sites' word seed: one entry per phrase, a text per language code. */
const SEED = "services/comms/marketing/seed/site-words.json";
type SeedEntry = { key: string; text: Record<string, string> };
function seedEntries(): SeedEntry[] {
  const parsed: unknown = JSON.parse(readFileSync(join(ROOT, SEED), "utf8"));
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((raw: unknown): SeedEntry[] => {
    if (!raw || typeof raw !== "object") return [];
    const fields = Object.entries(raw);
    const key = fields.find(([k]) => k === "key")?.[1];
    if (typeof key !== "string") return [];
    const text: Record<string, string> = {};
    for (const [k, v] of fields)
      if (k !== "key" && k !== "where" && typeof v === "string") text[k] = v;
    return [{ key, text }];
  });
}

/** The settled academy-setting wording, in every catalogue that carries the key. */
const WEBSITE_VAT_NONE: Readonly<Record<string, string>> = {
  "en.json": "This academy does not charge VAT",
  "ar.json": "هذه الأكاديمية لا تتقاضى ضريبة القيمة المضافة",
  "ru.json": "Эта академия не взимает НДС",
  "es.json": "Esta academia no cobra IVA",
  "fr.json": "Cette académie ne facture pas la TVA",
  "hi.json": "यह अकादमी VAT नहीं लेती",
  "pt-BR.json": "Esta academia não cobra IVA",
  "ur.json": "یہ اکیڈمی VAT وصول نہیں کرتی",
};

/** The academy website's own VAT line (`live.vatNone`, shown beside its fees). */
const SITE_VAT_NONE: Readonly<Record<string, string>> = {
  en: "This academy does not charge VAT.",
  ar: "هذه الأكاديمية لا تتقاضى ضريبة القيمة المضافة.",
  ru: "Эта академия не взимает НДС.",
};

/**
 * The invoicing settings' line for a scope with no invoicing entity
 * (`console.commerce.settings.invoicing.where.noVat`). The "Organisation / branch" table shows it on
 * a row of any level, the organisation itself included, so it names no level (AGENTS.md rule 10).
 */
const WHERE_NO_VAT_KEY = "console.commerce.settings.invoicing.where.noVat";
const WHERE_NO_VAT: Readonly<Record<string, string>> = {
  "en.json": "Does not charge VAT",
  "ar.json": "لا تتقاضى ضريبة القيمة المضافة",
  "ru.json": "Не взимает НДС",
};

/** Level words a scope-neutral line never carries (en, ar, ru). */
const LEVEL_WORD =
  /\b(?:branch|organi[sz]ation|region|academy)\b|فرع|منظمة|منطقة|أكاديمية|филиал|организац|регион|академи/i;

describe("the no-VAT claim patterns (ACA-2812)", () => {
  it("catch every claim form the product and the landing used", () => {
    for (const planted of [
      "No VAT charged",
      "No VAT is charged.",
      "No VAT is charged on Academorix prices.",
      "Academorix's own fees carry no VAT; an academy's invoices follow its own VAT status.",
      "VAT is not currently charged: the company is not registered for VAT.",
      "Monthly, in AED. VAT not currently charged.",
      "No VAT on Academorix prices.",
      "VAT-free plans",
      "VAT: none",
      "НДС не взимается",
      "У филиала нет организации для выставления счетов — НДС не начисляется.",
      "لا تُحتسب ضريبة قيمة مضافة",
      "لا توجد جهة فوترة لهذا الفرع — لن تُحتسب ضريبة القيمة المضافة.",
      "لا ضريبة قيمة مضافة على أسعار أكاديموريكس",
      "بلا ضريبة",
    ])
      expect(claims(planted), planted).toBe(true);
  });

  it("pass the ruling's sentences and the invoicing facts that are not a price claim", () => {
    for (const fine of [
      "Prices exclude VAT; VAT is added where the law requires it.",
      "AED 449.00 a month, excluding VAT",
      "What families pay is set by your academy and includes any VAT it charges.",
      "Prices include VAT",
      "Refundable deposit",
      ...Object.values(WEBSITE_VAT_NONE),
      ...Object.values(SITE_VAT_NONE),
      ...Object.values(WHERE_NO_VAT),
      "No invoicing entity for this branch, so it does not charge VAT on this order.",
      "Invoices go out without VAT until you add a number.",
      "No VAT applies in {country}.",
      "Per line the invoice carries no VAT.",
      "No VAT reclaim",
      "Цена (без НДС)",
      "В стране «{country}» НДС не применяется.",
      "تصدر الفواتير بدون ضريبة حتى تضيف رقماً.",
    ])
      expect(claims(fine), fine).toBe(false);
  });
});

describe("no catalogue or site word says no VAT is charged (ACA-2812)", () => {
  it("every app catalogue (all languages) is free of no-VAT claims", () => {
    const files = catalogueFiles();
    expect(files.length).toBeGreaterThanOrEqual(15);
    const offenders = files.flatMap((file) =>
      Object.entries(stringValues(`${LOCALES_DIR}/${file}`))
        .filter(([, value]) => claims(value))
        .map(([key]) => `${file} ${key}`),
    );
    expect(offenders).toEqual([]);
  });

  it("the website VAT setting reads 'This academy does not charge VAT' in every catalogue", () => {
    const key = "console.website.policies.vat.none";
    for (const file of catalogueFiles()) {
      const value = stringValues(`${LOCALES_DIR}/${file}`)[key];
      if (value === undefined) continue;
      expect(value, `${file} ${key}`).toBe(WEBSITE_VAT_NONE[file]);
    }
    for (const file of ["en.json", "ar.json", "ru.json"])
      expect(stringValues(`${LOCALES_DIR}/${file}`)[key], file).toBe(WEBSITE_VAT_NONE[file]);
  });

  it("the invoicing table's no-entity line names no level, in en, ar and ru", () => {
    for (const [file, want] of Object.entries(WHERE_NO_VAT)) {
      const value = stringValues(`${LOCALES_DIR}/${file}`)[WHERE_NO_VAT_KEY];
      expect(value, `${file} ${WHERE_NO_VAT_KEY}`).toBe(want);
      expect(LEVEL_WORD.test(want), `${file} ${want}`).toBe(false);
    }
    for (const planted of [
      "This branch does not charge VAT",
      "هذا الفرع لا يتقاضى ضريبة القيمة المضافة",
      "Этот филиал не взимает НДС",
    ])
      expect(LEVEL_WORD.test(planted), planted).toBe(true);
  });

  it("the academy sites' word seed is free of no-VAT claims in every language", () => {
    const entries = seedEntries();
    expect(entries.length).toBeGreaterThan(500);
    const offenders = entries.flatMap((e) =>
      Object.entries(e.text)
        .filter(([, value]) => claims(value))
        .map(([lang]) => `${e.key} ${lang}`),
    );
    expect(offenders).toEqual([]);
  });

  it("the academy website's VAT line is the settled sentence in en, ar and ru", () => {
    const entry = seedEntries().find((e) => e.key === "live.vatNone");
    expect(entry?.text).toMatchObject(SITE_VAT_NONE);
  });

  it("a deposit carries no VAT wording (catalogues and site words, en / ar / ru)", () => {
    const VAT_WORD = /\bVAT\b|ضريبة|НДС/i;
    const en = stringValues(`${LOCALES_DIR}/en.json`);
    const ar = stringValues(`${LOCALES_DIR}/ar.json`);
    const ru = stringValues(`${LOCALES_DIR}/ru.json`);
    const depositKeys = Object.keys(en).filter((k) => /\bdeposits?\b/i.test(en[k] ?? ""));
    expect(depositKeys.length).toBeGreaterThan(0);
    const offenders = depositKeys.flatMap((k) =>
      [
        ["en", en[k]],
        ["ar", ar[k]],
        ["ru", ru[k]],
      ].flatMap(([lang, value]) => (value && VAT_WORD.test(value) ? [`${lang} ${k}`] : [])),
    );
    const seedOffenders = seedEntries()
      .filter((e) => /\bdeposits?\b/i.test(e.text.en ?? ""))
      .flatMap((e) =>
        ["en", "ar", "ru"].flatMap((lang) => {
          const value = e.text[lang];
          return value && VAT_WORD.test(value) ? [`seed ${lang} ${e.key}`] : [];
        }),
      );
    expect([...offenders, ...seedOffenders]).toEqual([]);
  });
});

describe("no no-VAT claim in code, content or docs (ACA-2812)", () => {
  it("every walked file is free of no-VAT claims", () => {
    const files = textFiles().filter((rel) => !notWalked(rel));
    expect(files.length).toBeGreaterThan(1000);
    expect(files).toContain(`${LOCALES_DIR}/en.json`);
    expect(files).toContain(SEED);
    const offenders = files.flatMap((rel) => {
      const path = join(ROOT, rel);
      if (statSync(path).size > MAX_BYTES) return [];
      return claimLines(rel, readFileSync(path, "utf8"));
    });
    expect(offenders).toEqual([]);
  }, 120_000);

  it("every path left out of the walk exists and says why", () => {
    for (const [path, reason] of [...Object.entries(HISTORICAL), ...Object.entries(LANDING)]) {
      expect(reason.length, path).toBeGreaterThan(10);
      const exists = path.endsWith("-")
        ? readdirSync(join(ROOT, path.slice(0, path.lastIndexOf("/")))).some((f) =>
            f.startsWith(path.slice(path.lastIndexOf("/") + 1)),
          )
        : existsSync(join(ROOT, path));
      expect(exists, path).toBe(true);
    }
  });

  it("the lists leave out nothing else: the product's own words are walked", () => {
    for (const rel of [
      "apps/console/src/components/website/policies-drawer.tsx",
      "apps/sites/scripts/site-words.test.mjs",
      "packages/academorix/domain/src/pricing-catalogue.ts",
      "packages/academorix/api/src/generated/encore/marketing.ts",
      "services/comms/marketing/site-policies.ts",
      "services/insights/assistant/generated/help-corpus.ts",
      "docs/sales/pricing-sheet.md",
      "docs/legal/company-facts.md",
    ])
      expect(notWalked(rel), rel).toBe(false);
    expect(notWalked("docs/legal/v2.2/CHANGES.md")).toBe(true);
    expect(notWalked("docs/specs/055-academy-community/decisions.md")).toBe(true);
    expect(notWalked("apps/web/lib/marketing/vat.ts")).toBe(true);
  });

  it("a claim planted in a walked file's text is reported with its line", () => {
    const planted = "intro\nPrices in AED, no VAT charged.\nend";
    expect(claimLines("docs/sales/pricing-sheet.md", planted)).toEqual([
      "docs/sales/pricing-sheet.md:2",
    ]);
  });
});
