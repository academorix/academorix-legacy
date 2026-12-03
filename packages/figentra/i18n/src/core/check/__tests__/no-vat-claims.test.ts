/**
 * No "No VAT" claim in the product (ACA-2812), in all 15 languages. The VAT ruling (owner 29 Nov
 * 2026, CTO 30 Nov 2026):
 *
 *   - Academorix's own prices to academies: "Prices exclude VAT; VAT is added where the law requires
 *     it." Short forms: "Prices exclude VAT", "..., excluding VAT".
 *   - To families: "What families pay is set by your academy and includes any VAT it charges."
 *   - The academy setting for an academy that does not charge VAT: "This academy does not charge
 *     VAT". One that does: "Prices include VAT".
 *   - Deposits: "Refundable deposit", with no VAT wording.
 *
 * A sentence saying that no VAT is charged (each language's forms in `NO_VAT_CLAIM_BY_LANGUAGE`) is
 * a claim the ruling removes. This walk fails when one comes back in a catalogue, the academy sites'
 * word seed, code, content or docs. A line stating an academy's own tax status names who does not
 * charge VAT ("Does not charge VAT") and stays. Facts that are not a price claim stay and trip
 * nothing: an unregistered academy's invoices "go out without VAT", an order with no invoicing entity
 * whose invoice "goes out without VAT", an expense with no VAT, the "No VAT" tax regime label, "Без
 * НДС" (Russian for "excluding VAT"). Where a language says such a fact with the claim's own verb,
 * the key is in `OPERATIONAL_LABELS`, with its reason. The no-entity lines (`LEVEL_NEUTRAL`) name no
 * level in any language (AGENTS.md rule 10).
 *
 * Two lists are not walked, each entry with its reason: `HISTORICAL` (records kept as written) and
 * `LANDING` (the pitch deck, the landing's own tests and the generated Assistant corpus; each entry
 * says what is left).
 *
 * The marketing site is walked (ACA-3112): its web content, its catalogues (`public/i18n`), its
 * constants and README, the content studio and the end-to-end tests of the landing. Its page words
 * say one thing about VAT: "Prices exclude VAT; VAT is added where the law requires it." (short
 * forms "Prices exclude VAT", "..., excluding VAT"); a family price only where it belongs to a
 * family: "set by your academy, includes any VAT it charges". Any "No VAT" style claim fails the
 * walk there in every language (`LANDING_NO_VAT_CLAIM_BY_LANGUAGE`: the old forms of every
 * catalogue, and the English "no VAT" itself, not "No VAT number yet").
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/** The repository root (this file is packages/figentra/i18n/src/core/check/__tests__/). */
const ROOT = fileURLToPath(new URL("../../../../../../../", import.meta.url));

/** This file: it plants claims to prove the patterns, so the walk leaves it out. */
const SELF = "packages/figentra/i18n/src/core/check/__tests__/no-vat-claims.test.ts";

/**
 * Text as the patterns read it: Unicode NFC first (a Bengali or Devanagari letter typed composed or
 * decomposed reads the same), then without Arabic diacritics (harakat, shadda, sukun, dagger alif),
 * which vary between writers.
 */
const bare = (s: string): string => s.normalize("NFC").replace(/[ً-ْٰ]/g, "");

/** A pattern in a script with composed letters, normalised the way `bare` normalises the text. */
const nfc = (source: string): RegExp => new RegExp(source.normalize("NFC"), "iu");

/**
 * A sentence that says no VAT is charged, per language (the catalogue file names in
 * check.config.json). Matched on `bare` text, every pattern against every text. Each language's
 * settled lines (`WHERE_NO_VAT`, `QUOTE_NO_ISSUER`, `WEBSITE_VAT_NONE`, `SITE_VAT_NONE`) name who
 * does not charge VAT and trip none of them.
 */
const NO_VAT_CLAIM_BY_LANGUAGE: Readonly<Record<string, readonly RegExp[]>> = {
  en: [
    /\bno VAT (?:is )?charged\b/i,
    /\bVAT (?:is )?not (?:currently )?(?:charged|added)\b/i,
    /\b(?:prices?|fees?|plans?|add-ons?|subscriptions?)\b[^.\n]{0,40}\bcarr(?:y|ies) no VAT\b/i,
    /\bno VAT on (?:Academorix|our|any|its)\b/i,
    /\bVAT[- ]free\b/i,
    /\bfree of VAT\b/i,
    /\bVAT:\s*none\b/i,
  ],
  ar: [/بلا ضريبة/, /لا ضريبة قيمة مضافة/, /(?:لا|لن) تحتسب ضريبة/, /لا تفرض ضريبة/],
  ru: [/НДС не (?:взимается|начисляется)/i, /Без НДС на цены/i],
  es: [
    /\bno se cobra(?:rá)? (?:el )?IVA\b/i,
    /\bno cobramos (?:el )?IVA\b/i,
    /\bIVA no cobrad[oa]/i,
    /\bsin cobro de IVA\b/i,
    /\blibre de IVA\b/i,
  ],
  fr: [
    /\baucune TVA n['’](?:est|sera) (?:factur|appliqu|per[cç]u)/i,
    /\bpas de TVA (?:factur|appliqu|per[cç]u)/i,
    /\bTVA non (?:factur|per[cç]u)/i,
    /\bla TVA n['’]est pas (?:factur|per[cç]u)/i,
  ],
  "pt-BR": [
    /\bsem cobran[cç]a de IVA\b/i,
    /\bnenhum IVA (?:é|será) cobrado/i,
    /\bIVA não (?:é |será )?cobrado/i,
    /\bnão (?:é|será) cobrado (?:o )?IVA\b/i,
    /\blivre de IVA\b/i,
  ],
  de: [
    /\bkeine (?:MwSt|Mehrwertsteuer|Umsatzsteuer|USt)\.? (?:wird )?(?:berechnet|erhoben)/i,
    /\b(?:MwSt|Mehrwertsteuer|Umsatzsteuer|USt)\.? wird nicht (?:berechnet|erhoben)/i,
    /\b(?:MwSt|Mehrwertsteuer|Umsatzsteuer)\.?-?frei\b/i,
  ],
  tr: [/\bKDV (?:uygulanmaz|alınmaz|alınmıyor|tahsil edilmez|tahsil edilmiyor)/i],
  fa: [nfc("مالیات بر ارزش افزوده (?:دریافت|اعمال|اخذ|محاسبه) نمی[‌ ]?(?:شود|گردد)")],
  fil: [
    /\bwalang (?:sinisingil|sisingilin|sisingiling|siningil)(?: na)? VAT\b/i,
    /\bhindi (?:sinisingil|sisingilin|siningil) ang VAT\b/i,
  ],
  hi: [nfc("(?:VAT|वैट) नहीं (?:लगता|लगेगा|लिया जाता|लिया जाएगा|वसूला जाता|वसूला जाएगा)")],
  ur: [nfc("(?:VAT|ویٹ) نہیں لگتا"), nfc("(?:VAT|ویٹ) وصول نہیں کیا جا(?:تا|ئے گا)")],
  bn: [nfc("(?:ভ্যাট|VAT) (?:নেওয়া|নেয়া|ধরা|আদায় করা|চার্জ করা) (?:হয়|হবে) না")],
  ml: [nfc("(?:^|[.,:;—–]\\s*)(?:വാറ്റ്|VAT) (?:ഈടാക്കുന്നില്ല|ഈടാക്കില്ല)"), nfc("(?:വാറ്റ്|VAT)[- ]?രഹിത")],
  "zh-Hans": [
    nfc("(?:^|[，。：；、,.:;—\\s])(?:不|无需|无须)(?:收取?|征收|加收)增值税"),
    nfc("增值税[：:]\\s*无"),
  ],
};

const NO_VAT_CLAIM: readonly RegExp[] = Object.values(NO_VAT_CLAIM_BY_LANGUAGE).flat();

/**
 * The marketing site's own claims (ACA-3112): the forms its catalogues carried, per language (the
 * catalogue file names in `apps/academorix/landing/public/i18n`), and the English "no VAT" itself.
 * Matched on `bare` text, only in the landing's sources (`landingPath`). Not claims: "No VAT number
 * yet" (the console's setup screen), "Prices exclude VAT" and each language's "excluding VAT"
 * ("zzgl. MwSt", "hors TVA", "KDV hariç", "без НДС", "不含增值税", "غير شامل ضريبة القيمة المضافة").
 */
const LANDING_NO_VAT_CLAIM_BY_LANGUAGE: Readonly<Record<string, readonly RegExp[]>> = {
  en: [
    /\bno VAT\b(?! number)/i,
    /\bVAT[- ]free\b/i,
    /\bfree of VAT\b/i,
    /\bVAT (?:is )?not (?:currently )?(?:charged|added)\b/i,
    /\bVAT not currently charged\b/i,
  ],
  ar: [
    /(?:لا|لن) (?:تفرض|تحتسب|نحتسب) ضريبة/,
    /دون (?:احتساب )?ضريبة القيمة المضافة/,
    /لا تتضمن ضريبة القيمة المضافة/,
  ],
  ru: [
    /НДС не (?:взимается|начисляется|включают)/i,
    /НДС (?:на|с) (?:цены?|цен|тарифы) Academorix/i,
    /Academorix НДС нет/i,
  ],
  es: [/\bSin IVA\b/, /\bsin cobrar IVA\b/i, /\bno (?:llevan|cobramos|se cobra) (?:el )?IVA\b/i],
  fr: [
    /\b(?:aucune|pas de|sans) TVA\b/i,
    /\bTVA non facturée\b/i,
    /\bne comporte(?:nt)? (?:pas )?de TVA\b/i,
  ],
  "pt-BR": [
    /\bSem IVA\b/,
    /\bsem (?:cobrança de IVA|IVA cobrado)\b/i,
    /\bnão (?:cobramos|é cobrado|há|têm|tem) (?:cobrança de )?IVA\b/i,
    /\bnenhum IVA é cobrado\b/i,
  ],
  de: [
    /\bkeine (?:MwSt|Mehrwertsteuer|Umsatzsteuer|USt)\b/i,
    /\bohne (?:berechnete )?(?:MwSt|Mehrwertsteuer)\b/i,
  ],
  tr: [/\bKDV (?:alınmaz|uygulanmaz|eklenmez|yok|içermez)\b/i],
  fa: [nfc("بدون دریافت مالیات بر ارزش افزوده"), nfc("مالیات بر ارزش افزوده (?:ندارد|نیست)")],
  fil: [/\bwalang (?:sinisingil na )?VAT\b/i],
  hi: [nfc("(?:VAT|वैट) नहीं")],
  ur: [nfc("(?:VAT|ویٹ) (?:نہیں|چارج نہیں|وصول نہیں)")],
  bn: [nfc("(?:ভ্যাট|VAT) (?:নেওয়া|নেয়া|ধরা|ধার্য করা|যুক্ত থাকে) (?:হয় )?না"), nfc("(?:ভ্যাট|VAT) নেই")],
  ml: [nfc("(?:വാറ്റ്|VAT) (?:ഈടാക്കുന്നില്ല|ഇല്ല)")],
  "zh-Hans": [nfc("不(?:收取?|征收|加收)增值税")],
};

/** The landing's catalogues (one flat file per language, `{ strings, marks }`). */
const LANDING_I18N = "apps/academorix/landing/public/i18n";
const LANDING_FILES: readonly string[] = [
  "ar",
  "bn",
  "de",
  "es",
  "fa",
  "fil",
  "fr",
  "hi",
  "ml",
  "pt-br",
  "ru",
  "tr",
  "ur",
  "zh-hans",
];
/** The one sentence every landing catalogue carries for the VAT rule (its English text is the key). */
const LANDING_VAT_RULE = "Prices exclude VAT; VAT is added where the law requires it";

const LANDING_NO_VAT_CLAIM: readonly RegExp[] = Object.values(
  LANDING_NO_VAT_CLAIM_BY_LANGUAGE,
).flat();

/** The sources of the marketing site that the walk holds to `LANDING_NO_VAT_CLAIM` as well. */
const LANDING_TREES: readonly string[] = [
  "apps/academorix/landing/",
  "apps/academorix/cms/",
  "apps/e2e/src/__tests__/landing/",
];

const landingPath = (rel: string): boolean => LANDING_TREES.some((p) => rel.startsWith(p));

const landingClaims = (text: string): boolean => {
  const t = bare(text);
  return LANDING_NO_VAT_CLAIM.some((re) => re.test(t));
};

/** A claim in `text` read as the file at `rel` is held to: the product's forms, plus the landing's. */
const claimsIn = (rel: string, text: string): boolean =>
  claims(text) || (landingPath(rel) && landingClaims(text));

const claims = (text: string): boolean => {
  const t = bare(text);
  return NO_VAT_CLAIM.some((re) => re.test(t));
};

/**
 * Catalogue keys that state a fact, not a price claim, in words some language shares with the old
 * claim (key -> reason). Their values are not reported, in the catalogues or in the walk.
 */
const OPERATIONAL_LABELS: Readonly<Record<string, string>> = {
  "console.onb.fees.taxNone":
    "onboarding: a country with no VAT at all ('No VAT applies in {country}'); Turkish 'KDV uygulanmaz' and Persian 'اعمال نمی‌شود' are the old claim's verbs",
  "console.vat.noVatCountry":
    "VAT settings: the same country fact, then that invoices go out without VAT; Turkish and Persian use the old claim's verbs as above",
};

const I18N_DIR = "packages/figentra/i18n";
/** The catalogue folder as check.config.json names it (relative to `I18N_DIR`). */
const CATALOGUE_DIR = "assets/lang";
const LOCALES_DIR = `${I18N_DIR}/${CATALOGUE_DIR}`;

/**
 * Records kept as written, not walked (path prefix -> reason). A wording change in one of them is a
 * new record or version, never an edit of the old one.
 */
const HISTORICAL: Readonly<Record<string, string>> = {
  "apps/academorix/docs/src/internal/adr/":
    "architecture decision records: what was decided, as it was written then",
  "apps/academorix/docs/src/internal/standards/reviews/":
    "dated translation-review sheets: the words as they were reviewed",
  "apps/academorix/docs/src/internal/product/community-word-lists/":
    "dated translation-review sheets: the words as they were reviewed",
  "apps/academorix/docs/src/internal/policies/legal/v1.0/":
    "a published legal version: a change is a new version",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.1/":
    "a published legal version: a change is a new version",
  "apps/academorix/docs/src/internal/policies/legal/v2.2/":
    "a published legal version: a change is a new version",
  "apps/academorix/docs/src/internal/policies/legal/v2.2.1/":
    "a published legal version (v2.2 as corrected, ACA-3058): a change is a new version",
  "apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md":
    "the pilot agreement v1.7, a contract text for signature: its VAT clause (4.5) changes only in a new version through the legal lane",
  "apps/academorix/docs/src/internal/runbooks/owner-decisions-": "the owner's dated decision logs",
};

/** File names that are records wherever they sit: change logs and decision logs. */
const HISTORICAL_NAMES: readonly RegExp[] = [
  /(?:^|\/)(?:CHANGES|CHANGELOG)[^/]*\.md$/i,
  /^(?:docs|apps\/academorix\/docs\/src\/internal)\/.*decisions?[^/]*\.md$/i,
];

/**
 * Not walked, besides `HISTORICAL` (path prefix -> reason). The marketing site's page words are
 * walked since ACA-3112 (`apps/academorix/landing/src`, `public`, the README, the content studio and
 * the end-to-end tests of the landing); what stays out is a record of the old words, a test that
 * plants them, or a file generated elsewhere.
 */
const LANDING: Readonly<Record<string, string>> = {
  "apps/academorix/landing/scripts/": `the landing's own tests and capture sources: they assert and plant the words (an old offer in founding-offer-copy.test.mjs, patterns in live-claims.test.mjs, compare-column-sources.test.mjs) to prove their checks, and the compare-column test walks the column's VAT line itself`,
  "apps/academorix/pitch/": `the pitch deck: its VAT note ("Academorix's own fees carry no VAT", the pricing slide's "VAT not currently charged") is rewritten with the deck, by the deck's lane, with its own deck-values test; not part of the landing words of ACA-3112`,
  "services/academorix/assistant/src/modules/assistant/generated/public-help-corpus.ts": `generated by services/scripts/public-help-corpus-gen.ts from the marketing site's product, AI, pricing and safety pages (ACA-3112 rewrote its VAT lines to the page words by the same text rules; the generator confirms it: 'pnpm --filter @academorix/backend public-help-corpus:gen --check'); it is walked again once the generator has run on the landing words, because 'public-help.test.ts' checks it is current`,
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

/** In a catalogue file, the line of an `OPERATIONAL_LABELS` key. */
const operationalLine = (rel: string, line: string): boolean =>
  rel.startsWith(`${LOCALES_DIR}/`) &&
  Object.keys(OPERATIONAL_LABELS).some((key) =>
    line.trimStart().startsWith(`${JSON.stringify(key)}:`),
  );

/** The lines of `text` that carry a claim, as "path:line". */
function claimLines(rel: string, text: string): string[] {
  if (!claimsIn(rel, text)) return [];
  return text
    .split("\n")
    .flatMap((line, i) =>
      claimsIn(rel, line) && !operationalLine(rel, line) ? [`${rel}:${String(i + 1)}`] : [],
    );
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

/** The `strings` of a landing catalogue (`{ strings, marks }`): its string values by English key. */
function stringsOf(path: string): Record<string, string> {
  const parsed: unknown = JSON.parse(readFileSync(join(ROOT, path), "utf8"));
  const strings =
    parsed && typeof parsed === "object"
      ? Object.entries(parsed).find(([k]) => k === "strings")?.[1]
      : undefined;
  const out: Record<string, string> = {};
  if (strings && typeof strings === "object")
    for (const [key, value] of Object.entries(strings))
      if (typeof value === "string") out[key] = value;
  return out;
}

const catalogueFiles = (): string[] =>
  readdirSync(join(ROOT, LOCALES_DIR)).filter((f) => f.endsWith(".json"));

/** A list from the i18n check's config (check.config.json), as catalogue file names. */
function checkConfigList(field: "source" | "targets" | "partialTargets"): string[] {
  const parsed: unknown = JSON.parse(
    readFileSync(join(ROOT, I18N_DIR, "check.config.json"), "utf8"),
  );
  if (!parsed || typeof parsed !== "object") return [];
  const value: unknown = Object.entries(parsed).find(([k]) => k === field)?.[1];
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const prefix = `${CATALOGUE_DIR}/`;
  return list.flatMap((v) =>
    typeof v === "string" ? [v.startsWith(prefix) ? v.slice(prefix.length) : v] : [],
  );
}

/** The 15 language catalogues: the source, the full targets and the partial targets. */
const languageFiles = (): string[] => [
  ...checkConfigList("source"),
  ...checkConfigList("targets"),
  ...checkConfigList("partialTargets"),
];

/** A language's catalogue file name ("pt-BR" -> "pt-BR.json"). */
const fileOf = (language: string): string => `${language}.json`;

/** The academy sites' word seed: one entry per phrase, a text per language code. */
const SEED = "services/academorix/marketing/src/database/seeders/site-words.json";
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
const WEBSITE_VAT_NONE_KEY = "console.website.policies.vat.none";
const WEBSITE_VAT_NONE: Readonly<Record<string, string>> = {
  "en.json": "This academy does not charge VAT",
  "ar.json": "هذه الأكاديمية لا تتقاضى ضريبة القيمة المضافة",
  "ru.json": "Эта академия не взимает НДС",
  "es.json": "Esta academia no cobra IVA",
  "fr.json": "Cette académie ne facture pas la TVA",
  "hi.json": "यह अकादमी VAT नहीं लेती",
  "pt-BR.json": "Esta academia não cobra IVA",
  "ur.json": "یہ اکیڈمی VAT وصول نہیں کرتی",
  // 22d made de, tr, fa and fil full targets with this screen (ACA-2630): the academy's own
  // subject on each language's settled "does not charge VAT" line (WHERE_NO_VAT below).
  "de.json": "Diese Akademie berechnet keine MwSt.",
  "fa.json": "این آکادمی مالیات بر ارزش افزوده دریافت نمی‌کند",
  "fil.json": "Hindi naniningil ng VAT ang akademyang ito",
  "tr.json": "Bu akademi KDV tahsil etmez",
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
  "bn.json": "ভ্যাট নেয় না",
  "de.json": "Berechnet keine MwSt.",
  "es.json": "No cobra IVA",
  "fa.json": "مالیات بر ارزش افزوده دریافت نمی‌کند",
  "fil.json": "Hindi naniningil ng VAT",
  "fr.json": "Ne facture pas la TVA",
  "hi.json": "VAT नहीं लेते",
  "pt-BR.json": "Não cobra IVA",
  "tr.json": "KDV tahsil etmez",
  "ur.json": "VAT وصول نہیں کرتے",
};

/**
 * The new-order quote's line when no invoicing entity covers the order
 * (`console.commerce.orderCreate.quote.noIssuer`): the server bills such an order at 0%, so its
 * invoice goes out without VAT, an operational fact the ruling keeps. The order may sit on a scope
 * of any level, or on none the form picked, so the line names the order, never a level (AGENTS.md
 * rule 10); each language says it with its own "invoices go out without VAT" fact (`FINE`).
 */
const QUOTE_NO_ISSUER_KEY = "console.commerce.orderCreate.quote.noIssuer";
const QUOTE_NO_ISSUER: Readonly<Record<string, string>> = {
  "en.json": "No invoicing entity covers this order, so its invoice goes out without VAT.",
  "ar.json": "لا توجد جهة فوترة لهذا الطلب، لذلك تصدر فاتورته بدون ضريبة القيمة المضافة.",
  "ru.json":
    "Для этого заказа нет юрлица, выставляющего счета, поэтому счёт по нему выставляется без НДС.",
  "bn.json": "এই অর্ডারের জন্য কোনো ইনভয়েসিং এনটিটি নেই, তাই এর ইনভয়েস ভ্যাট ছাড়াই যাবে।",
  "de.json":
    "Für diese Bestellung gibt es keinen Rechnungsträger, daher geht ihre Rechnung ohne MwSt. hinaus.",
  "es.json": "No hay entidad de facturación para este pedido, así que su factura se emite sin IVA.",
  "fa.json":
    "برای این سفارش نهاد صادرکنندهٔ صورتحساب وجود ندارد، بنابراین صورتحساب آن بدون مالیات بر ارزش افزوده صادر می‌شود.",
  "fil.json":
    "Walang invoicing entity para sa order na ito, kaya lalabas ang invoice nito nang walang VAT.",
  "fr.json":
    "Aucune entité de facturation pour cette commande, sa facture est donc émise sans TVA.",
  "hi.json":
    "इस ऑर्डर के लिए कोई इनवॉइस जारी करने वाली संस्था नहीं है, इसलिए इसका इनवॉइस बिना वैट के जारी होगा।",
  "pt-BR.json": "Não há entidade de faturamento para este pedido, então a fatura dele sai sem IVA.",
  "tr.json": "Bu sipariş için faturalayan kuruluş yok, bu yüzden faturası KDV'siz gönderilir.",
  "ur.json":
    "اس آرڈر کے لیے کوئی انوائس جاری کرنے والا ادارہ نہیں، اس لیے اس کا انوائس ویٹ کے بغیر جاری ہوگا۔",
};

/**
 * The quote line as it read before ACA-2812's level ruling, one per catalogue: each named the scope
 * by a level word ("this branch", Standort, sede, site, unidade, şube, ...), the hard-coded level
 * the guard below now refuses.
 */
const QUOTE_NO_ISSUER_LEVELLED: readonly string[] = [
  "No invoicing entity for this branch, so it does not charge VAT on this order.",
  "لا توجد جهة فوترة لهذا الفرع، لذلك لا يتقاضى ضريبة القيمة المضافة على هذا الطلب.",
  "У этого филиала нет организации для выставления счетов, поэтому он не взимает НДС по этому заказу.",
  "এই শাখার জন্য কোনো ইনভয়েসিং এনটিটি নেই, তাই এই অর্ডারে এটি ভ্যাট নেয় না।",
  "Kein Rechnungsträger für diesen Standort, daher berechnet er für diese Bestellung keine MwSt.",
  "No hay entidad de facturación para esta sede, así que no cobra IVA en este pedido.",
  "برای این شعبه نهاد صادرکنندهٔ صورتحساب وجود ندارد، بنابراین برای این سفارش مالیات بر ارزش افزوده دریافت نمی‌کند.",
  "Walang invoicing entity para sa sangay na ito, kaya hindi ito naniningil ng VAT sa order na ito.",
  "Aucune entité de facturation pour ce site, il ne facture donc pas la TVA sur cette commande.",
  "इस शाखा के लिए कोई इनवॉइस जारी करने वाली संस्था नहीं है, इसलिए यह इस ऑर्डर पर वैट नहीं लेती।",
  "Nenhuma entidade de faturamento para esta unidade, então ela não cobra IVA neste pedido.",
  "Bu şube için faturalayan kuruluş yok, bu yüzden bu siparişte KDV tahsil etmez.",
  "اس برانچ کے لیے کوئی انوائس جاری کرنے والا ادارہ نہیں، اس لیے یہ اس آرڈر پر ویٹ وصول نہیں کرتی۔",
];

/**
 * The order drawer's line when no invoicing entity covers the order
 * (`console.commerce.orders.detail.noIssuer`, order-detail.tsx). Like the quote line it can stand for
 * a scope of any level, so it names the order, never a level (AGENTS.md rule 10; CTO 30 Nov).
 */
const ORDER_NO_ISSUER_KEY = "console.commerce.orders.detail.noIssuer";
const ORDER_NO_ISSUER: Readonly<Record<string, string>> = {
  "en.json": "No invoicing entity is assigned to this order.",
  "ar.json": "لم يُحدَّد كيان فوترة لهذا الطلب.",
  "ru.json": "Этому заказу не назначено юрлицо для выставления счетов.",
  "bn.json": "এই অর্ডারে কোনো ইনভয়েসিং এনটিটি দেওয়া নেই।",
  "de.json": "Dieser Bestellung ist kein Rechtsträger für die Rechnungsstellung zugewiesen.",
  "es.json": "Este pedido no tiene ninguna entidad de facturación asignada.",
  "fa.json": "هیچ نهاد صادرکنندهٔ صورتحسابی به این سفارش اختصاص داده نشده است.",
  "fil.json": "Walang invoicing entity na nakatalaga sa order na ito.",
  "fr.json": "Aucune entité de facturation n'est attribuée à cette commande.",
  "hi.json": "इस ऑर्डर को कोई इनवॉइस जारी करने वाली संस्था नहीं सौंपी गई है।",
  "pt-BR.json": "Nenhuma entidade de faturamento está atribuída a este pedido.",
  "tr.json": "Bu siparişe faturalayan kuruluş atanmamış.",
  "ur.json": "اس آرڈر کے لیے کوئی انوائس جاری کرنے والا ادارہ مقرر نہیں۔",
};

/** The order drawer's line as it read before the ruling, one per catalogue, each with a level word. */
const ORDER_NO_ISSUER_LEVELLED: readonly string[] = [
  "No invoicing entity is assigned to this branch.",
  "لم يُحدَّد كيان فوترة لهذا الفرع.",
  "Филиалу не назначено юрлицо для выставления счетов.",
  "এই শাখায় কোনো ইনভয়েসিং এনটিটি দেওয়া নেই।",
  "Diesem Standort ist kein Rechtsträger für die Rechnungsstellung zugewiesen.",
  "Esta sede no tiene ninguna entidad de facturación asignada.",
  "هیچ نهاد صادرکنندهٔ صورتحسابی به این شعبه اختصاص داده نشده است.",
  "Walang invoicing entity na nakatalaga sa sangay na ito.",
  "Aucune entité de facturation n'est attribuée à ce site.",
  "इस शाखा को कोई इनवॉइस जारी करने वाली संस्था नहीं सौंपी गई है।",
  "Nenhuma entidade de faturamento está atribuída a esta unidade.",
  "Bu şubeye faturalayan kuruluş atanmamış.",
  "اس برانچ کے لیے کوئی انوائس جاری کرنے والا ادارہ مقرر نہیں۔",
];

/**
 * Each settled line with the screen it sits on (key prefix). A partial catalogue may leave that
 * whole screen to English, which then shows the settled English line.
 */
const SETTLED: ReadonlyArray<{
  key: string;
  screen: string;
  want: Readonly<Record<string, string>>;
}> = [
  { key: WEBSITE_VAT_NONE_KEY, screen: "console.website.policies.", want: WEBSITE_VAT_NONE },
  { key: WHERE_NO_VAT_KEY, screen: "console.commerce.settings.invoicing.", want: WHERE_NO_VAT },
  { key: QUOTE_NO_ISSUER_KEY, screen: "console.commerce.orderCreate.", want: QUOTE_NO_ISSUER },
];

/** Level words a scope-neutral line never carries, in the 15 languages. */
const LEVEL_WORD =
  /\b(?:branch|organi[sz]ation|region|academy|Standort|Filiale|Akademie|sede|organizaci|regi[oó]n|academia|site|r[ée]gion|acad[ée]mie|unidade|organiza[cç]|regi[aã]o|organizasyon|akademi|sangay|organisasyon|rehiyon|akademya)|şube|bölge|فرع|منظمة|منطقة|أكاديمية|филиал|организац|регион|академи|شعبه|سازمان|منطقه|آکادمی|शाखा|संगठन|क्षेत्र|अकादमी|برانچ|تنظیم|ریجن|اکیڈمی|শাখা|প্রতিষ্ঠান|অঞ্চল|একাডেমি|ബ്രാഞ്ച്|ശാഖ|അക്കാദമി|分部|分校|机构|学院/i;

/**
 * The no-entity lines that name no level, in every catalogue that carries them (key -> its line per
 * catalogue): each can stand for a scope of any level, so a level word in it would be hard-coded.
 */
const LEVEL_NEUTRAL: ReadonlyArray<{ key: string; want: Readonly<Record<string, string>> }> = [
  { key: WHERE_NO_VAT_KEY, want: WHERE_NO_VAT },
  { key: QUOTE_NO_ISSUER_KEY, want: QUOTE_NO_ISSUER },
  { key: ORDER_NO_ISSUER_KEY, want: ORDER_NO_ISSUER },
];

/** Claims each language has used (catalogues, landing translations), caught by its own patterns. */
const PLANTED_CLAIMS: Readonly<Record<string, readonly string[]>> = {
  en: [
    "No VAT charged",
    "No VAT is charged.",
    "No VAT is charged on Academorix prices.",
    "Academorix's own fees carry no VAT; an academy's invoices follow its own VAT status.",
    "VAT is not currently charged: the company is not registered for VAT.",
    "Monthly, in AED. VAT not currently charged.",
    "No VAT on Academorix prices.",
    "VAT-free plans",
    "VAT: none",
  ],
  ar: [
    "لا تُحتسب ضريبة قيمة مضافة",
    "لا توجد جهة فوترة لهذا الفرع — لن تُحتسب ضريبة القيمة المضافة.",
    "لا ضريبة قيمة مضافة على أسعار أكاديموريكس",
    "بلا ضريبة",
  ],
  ru: [
    "НДС не взимается",
    "У филиала нет организации для выставления счетов — НДС не начисляется.",
  ],
  es: [
    "No se cobra IVA",
    "No hay entidad de facturación para esta sede: no se cobra IVA.",
    "para el plan {plan}, sin cobro de IVA.",
    "No se cobra IVA sobre los precios de Academorix.",
  ],
  fr: [
    "Aucune TVA n'est facturée",
    "Aucune entité de facturation pour ce site — aucune TVA n'est appliquée.",
    "Pas de TVA facturée",
  ],
  "pt-BR": [
    "Sem cobrança de IVA",
    "Nenhuma entidade de faturamento para esta unidade — nenhum IVA é cobrado.",
  ],
  de: [
    "Es wird keine MwSt. berechnet",
    "Kein Rechnungsträger für diesen Standort – es wird keine MwSt. berechnet.",
    "Auf Academorix-Preise wird keine MwSt. erhoben",
    "Vier Tarife nach Kapazität, keine Mehrwertsteuer berechnet",
  ],
  tr: ["KDV uygulanmaz", "Bu şube için faturalayan kuruluş yok — KDV uygulanmaz."],
  fa: [
    "مالیات بر ارزش افزوده اعمال نمی‌شود",
    "برای این شعبه نهاد صادرکنندهٔ صورتحساب وجود ندارد — مالیات بر ارزش افزوده دریافت نمی‌شود.",
  ],
  fil: [
    "Walang sinisingil na VAT",
    "Walang invoicing entity para sa sangay na ito — walang sisingiling VAT.",
  ],
  hi: [
    "VAT नहीं लगता",
    "इस शाखा के लिए कोई इनवॉइस जारी करने वाली संस्था नहीं है — कोई वैट नहीं लगेगा।",
    "कोई VAT नहीं लिया जाता",
  ],
  ur: [
    "کوئی VAT نہیں لگتا",
    "اس برانچ کے لیے کوئی انوائس جاری کرنے والا ادارہ نہیں — کوئی ویٹ نہیں لگتا۔",
    "VAT وصول نہیں کیا جاتا",
  ],
  bn: ["কোনো ভ্যাট নেওয়া হয় না", "এই শাখার জন্য কোনো ইনভয়েসিং এনটিটি নেই — কোনো ভ্যাট ধরা হবে না।"],
  ml: ["വാറ്റ് ഈടാക്കുന്നില്ല.", "പ്രതിമാസം, വാറ്റ് ഈടാക്കുന്നില്ല", "വാറ്റ് രഹിത പ്ലാനുകൾ"],
  "zh-Hans": ["不收取增值税", "每月，不收增值税", "增值税：无"],
};

/**
 * Per language: the ruling's sentences, the settled lines and the facts that are not a price claim
 * (invoices without VAT, a country with no VAT, an expense with no VAT), none of them a claim.
 */
const FINE: Readonly<Record<string, readonly string[]>> = {
  en: [
    "Prices exclude VAT; VAT is added where the law requires it.",
    "AED 449.00 a month, excluding VAT",
    "What families pay is set by your academy and includes any VAT it charges.",
    "Prices include VAT",
    "Refundable deposit",
    "Invoices go out without VAT until you add a number.",
    "No VAT applies in {country}.",
    "Per line the invoice carries no VAT.",
    "No VAT reclaim",
  ],
  ar: ["تصدر الفواتير بدون ضريبة حتى تضيف رقماً."],
  ru: ["Цена (без НДС)", "В стране «{country}» НДС не применяется."],
  es: [
    "Las facturas se emiten sin IVA hasta que añadas un número.",
    "Tus facturas no muestran IVA (operación exenta).",
    "Sin recuperación de IVA",
    "Sin IVA",
  ],
  fr: [
    "Les factures sont émises sans TVA tant que vous n’ajoutez pas de numéro.",
    "Aucune TVA ne s’applique en {country}.",
    "TVA non applicable, art. 293 B du CGI",
    "Pas de récupération de TVA",
  ],
  "pt-BR": [
    "As faturas saem sem IVA até você adicionar um número.",
    "Não há IVA em {country}.",
    "Suas faturas não mostram IVA (operação isenta).",
    "Sem IVA",
  ],
  de: [
    "Rechnungen gehen ohne MwSt. hinaus, bis Sie eine Nummer eintragen.",
    "In {country} fällt keine MwSt. an.",
    "MwSt.-befreit. Rechnungen weisen keine MwSt. aus.",
    "Keine MwSt.-Rückforderung",
  ],
  tr: [
    "Siz bir numara ekleyene kadar faturalar KDV'siz gönderilir.",
    "KDV'den muaf. Faturalarda KDV gösterilmez.",
    "KDV geri alınamaz",
  ],
  fa: [
    "تا وقتی شماره‌ای اضافه نکنید، صورتحساب‌ها بدون مالیات بر ارزش افزوده صادر می‌شوند.",
    "بدون استرداد مالیات بر ارزش افزوده",
  ],
  fil: [
    "Walang VAT sa {country}.",
    "Lalabas ang mga invoice nang walang VAT hangga't wala kang idinadagdag na numero.",
    "Walang VAT reclaim",
  ],
  hi: [
    "{country} में कोई VAT लागू नहीं होता।",
    "जारी हो चुके इनवॉइस में वैट नहीं जुड़ेगा",
    "कोई VAT नहीं",
    "वैट वापसी नहीं",
  ],
  ur: [
    "{country} میں VAT لاگو نہیں ہوتا۔",
    "جاری شدہ انوائس پر VAT نہیں لگے گا",
    "کوئی VAT نہیں",
    "VAT واپس نہیں",
  ],
  bn: [
    "{country}-এ ভ্যাট প্রযোজ্য নয়।",
    "আপনার ইনভয়েসে কোনো ভ্যাট দেখানো হয় না (ছাড়প্রাপ্ত সরবরাহ)।",
    "নম্বর যোগ না করা পর্যন্ত ইনভয়েস ভ্যাট ছাড়াই যাবে।",
  ],
  ml: ["ഈ അക്കാദമി വാറ്റ് ഈടാക്കുന്നില്ല", "{price} വാറ്റ് ഒഴികെ", "വില: {amount} (VAT ഒഴികെ)"],
  "zh-Hans": ["本学院不收取增值税", "{price}（不含增值税）", "价格：{amount}（不含增值税）"],
};

/** The settled lines in a language's catalogue file, as they are pinned above. */
const settledLines = (language: string): string[] =>
  [WEBSITE_VAT_NONE, WHERE_NO_VAT, QUOTE_NO_ISSUER].flatMap((table) => {
    const line = table[fileOf(language)];
    return line === undefined ? [] : [line];
  });

/** A VAT word in any of the 15 languages. */
const VAT_WORD =
  /\bVAT\b|ضريبة|НДС|\bIVA\b|\bTVA\b|MwSt|Mehrwertsteuer|Umsatzsteuer|\bKDV\b|ارزش افزوده|ভ্যাট|वैट|ویٹ|വാറ്റ്|增值税/i;

describe("the no-VAT claim patterns (ACA-2812)", () => {
  it("cover all 15 languages: patterns, planted claims and fine sentences for each", () => {
    const languages = languageFiles().map((f) => f.replace(/\.json$/, ""));
    expect(languages).toHaveLength(15);
    expect(new Set(languages).size).toBe(15);
    for (const table of [NO_VAT_CLAIM_BY_LANGUAGE, PLANTED_CLAIMS, FINE])
      expect(Object.keys(table).sort()).toEqual([...languages].sort());
    for (const language of languages) {
      expect(NO_VAT_CLAIM_BY_LANGUAGE[language]?.length, language).toBeGreaterThan(0);
      expect(existsSync(join(ROOT, LOCALES_DIR, fileOf(language))), language).toBe(true);
    }
  });

  it("catch every claim form the product and the landing used, each by its own language", () => {
    for (const [language, planted] of Object.entries(PLANTED_CLAIMS)) {
      const own = NO_VAT_CLAIM_BY_LANGUAGE[language] ?? [];
      for (const claim of planted) {
        expect(claims(claim), `${language}: ${claim}`).toBe(true);
        expect(
          own.some((re) => re.test(bare(claim))),
          `${language} own pattern: ${claim}`,
        ).toBe(true);
      }
    }
  });

  it("pass the ruling's sentences, the settled lines and the facts that are not a price claim", () => {
    for (const [language, fine] of Object.entries(FINE))
      for (const sentence of [...fine, ...settledLines(language)])
        expect(claims(sentence), `${language}: ${sentence}`).toBe(false);
    for (const sentence of Object.values(SITE_VAT_NONE))
      expect(claims(sentence), sentence).toBe(false);
  });
});

describe("no catalogue or site word says no VAT is charged (ACA-2812)", () => {
  it("every app catalogue (all languages) is free of no-VAT claims", () => {
    const files = catalogueFiles();
    expect(files.length).toBeGreaterThanOrEqual(15);
    const offenders = files.flatMap((file) =>
      Object.entries(stringValues(`${LOCALES_DIR}/${file}`))
        .filter(([key, value]) => !(key in OPERATIONAL_LABELS) && claims(value))
        .map(([key]) => `${file} ${key}`),
    );
    expect(offenders).toEqual([]);
  });

  it("each operational label exists, is no claim in English and is still needed", () => {
    const en = stringValues(`${LOCALES_DIR}/en.json`);
    for (const [key, reason] of Object.entries(OPERATIONAL_LABELS)) {
      expect(reason.length, key).toBeGreaterThan(10);
      const english = en[key];
      expect(english, key).toBeDefined();
      expect(english && claims(english), key).toBe(false);
      const trips = languageFiles().filter((file) => {
        const value = stringValues(`${LOCALES_DIR}/${file}`)[key];
        return value !== undefined && claims(value);
      });
      expect(trips.length, `${key} no longer trips a pattern: drop it`).toBeGreaterThan(0);
    }
  });

  it("all 15 catalogues carry each settled line, or leave its whole screen to English", () => {
    const partial = checkConfigList("partialTargets");
    const english = stringValues(`${LOCALES_DIR}/en.json`);
    for (const { key, want } of SETTLED) expect(english[key], key).toBe(want["en.json"]);
    const problems = SETTLED.flatMap(({ key, screen, want }) =>
      languageFiles().flatMap((file): string[] => {
        const values = stringValues(`${LOCALES_DIR}/${file}`);
        const value = values[key];
        if (value !== undefined) return value === want[file] ? [] : [`${file} ${key}: ${value}`];
        if (!partial.includes(file)) return [`${file} lacks ${key} but is not a partial catalogue`];
        const translated = Object.keys(values).filter((k) => k.startsWith(screen)).length;
        return translated === 0
          ? []
          : [`${file} translates ${String(translated)} keys of ${screen} but not ${key}`];
      }),
    );
    expect(problems).toEqual([]);
  });

  it("the no-entity lines (invoicing table, quote, order drawer) name no level, in every catalogue", () => {
    expect(LEVEL_NEUTRAL.map(({ key }) => key)).toEqual([
      WHERE_NO_VAT_KEY,
      QUOTE_NO_ISSUER_KEY,
      ORDER_NO_ISSUER_KEY,
    ]);
    const levelled = languageFiles().flatMap((file) => {
      const values = stringValues(`${LOCALES_DIR}/${file}`);
      return LEVEL_NEUTRAL.flatMap(({ key }) => {
        const value = values[key];
        return value !== undefined && LEVEL_WORD.test(value) ? [`${file} ${key}: ${value}`] : [];
      });
    });
    expect(levelled).toEqual([]);
    for (const { key, want } of LEVEL_NEUTRAL) {
      expect(Object.keys(want), key).toHaveLength(13);
      for (const line of Object.values(want)) expect(LEVEL_WORD.test(line), line).toBe(false);
    }
  });

  it("each catalogue carrying a no-entity line reads its neutral wording", () => {
    const drift = languageFiles().flatMap((file) => {
      const values = stringValues(`${LOCALES_DIR}/${file}`);
      return LEVEL_NEUTRAL.flatMap(({ key, want }) => {
        const value = values[key];
        return value === undefined || value === want[file] ? [] : [`${file} ${key}: ${value}`];
      });
    });
    expect(drift).toEqual([]);
    const english = stringValues(`${LOCALES_DIR}/en.json`);
    expect(english[ORDER_NO_ISSUER_KEY]).toBe("No invoicing entity is assigned to this order.");
  });

  it("the level-word pattern catches a level in a no-entity line, in every language", () => {
    for (const [levelled, neutral] of [
      [QUOTE_NO_ISSUER_LEVELLED, QUOTE_NO_ISSUER],
      [ORDER_NO_ISSUER_LEVELLED, ORDER_NO_ISSUER],
    ] as const) {
      expect(levelled).toHaveLength(Object.keys(neutral).length);
      for (const old of levelled) {
        expect(LEVEL_WORD.test(old), old).toBe(true);
        expect(Object.values(neutral), old).not.toContain(old);
      }
    }
    for (const planted of [
      "This branch does not charge VAT",
      "هذا الفرع لا يتقاضى ضريبة القيمة المضافة",
      "Этот филиал не взимает НДС",
      "Dieser Standort berechnet keine MwSt.",
      "Esta sede no cobra IVA",
      "Ce site ne facture pas la TVA",
      "Esta unidade não cobra IVA",
      "Bu şube KDV tahsil etmez",
      "این شعبه مالیات بر ارزش افزوده دریافت نمی‌کند",
      "Hindi naniningil ng VAT ang sangay na ito",
      "यह शाखा VAT नहीं लेती",
      "یہ برانچ VAT وصول نہیں کرتی",
      "এই শাখা ভ্যাট নেয় না",
      "ഈ ബ്രാഞ്ച് വാറ്റ് ഈടാക്കുന്നില്ല",
      "本分部不收取增值税",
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

  it("a deposit carries no VAT wording (all 15 catalogues, and the site words)", () => {
    const en = stringValues(`${LOCALES_DIR}/en.json`);
    const depositKeys = Object.keys(en).filter((k) => /\bdeposits?\b/i.test(en[k] ?? ""));
    expect(depositKeys.length).toBeGreaterThan(0);
    const offenders = languageFiles().flatMap((file) => {
      const values = stringValues(`${LOCALES_DIR}/${file}`);
      return depositKeys.flatMap((k) => {
        const value = values[k];
        return value && VAT_WORD.test(value) ? [`${file} ${k}`] : [];
      });
    });
    const seedOffenders = seedEntries()
      .filter((e) => /\bdeposits?\b/i.test(e.text.en ?? ""))
      .flatMap((e) =>
        Object.entries(e.text).flatMap(([lang, value]) =>
          VAT_WORD.test(value) ? [`seed ${lang} ${e.key}`] : [],
        ),
      );
    expect([...offenders, ...seedOffenders]).toEqual([]);
  });
});

describe("no no-VAT claim in code, content or docs (ACA-2812)", () => {
  it("every walked file is free of no-VAT claims", () => {
    const files = textFiles().filter((rel) => !notWalked(rel));
    expect(files.length).toBeGreaterThan(1000);
    expect(files).toContain(`${LOCALES_DIR}/en.json`);
    expect(files).toContain(`${LOCALES_DIR}/tr.json`);
    expect(files).toContain(SEED);
    for (const lang of LANDING_FILES) expect(files, lang).toContain(`${LANDING_I18N}/${lang}.json`);
    expect(files).toContain(
      "apps/academorix/landing/src/constants/marketing/content/docs/land/pricing.constant.ts",
    );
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
      "apps/academorix/console/src/components/website/policies-drawer.tsx",
      "apps/sites/sites/scripts/__tests__/site-words.test.mjs",
      "packages/academorix/domain/src/core/billing/pricing-catalogue.ts",
      "packages/academorix/api/src/core/generated/encore/marketing.ts",
      "services/academorix/marketing/src/modules/site/actions/site-policies.action.ts",
      "services/academorix/assistant/src/modules/assistant/generated/help-corpus.ts",
      "apps/academorix/docs/src/internal/product/sales/pricing-sheet.md",
      "apps/academorix/docs/src/internal/policies/legal/company-facts.md",
      "apps/academorix/landing/public/i18n/de.json",
      "apps/academorix/landing/src/components/land/README.md",
      "apps/academorix/landing/src/constants/marketing/content/docs/land/pricing.constant.ts",
      "apps/academorix/cms/src/constants/schema-types/sections/land/pricing.constant.ts",
      "apps/e2e/src/__tests__/landing/pricing.test.ts",
    ])
      expect(notWalked(rel), rel).toBe(false);
    expect(notWalked("apps/academorix/docs/src/internal/policies/legal/v2.2/CHANGES.md")).toBe(
      true,
    );
    expect(
      notWalked("apps/academorix/docs/src/internal/specs/055-academy-community/decisions.md"),
    ).toBe(true);
    expect(notWalked("apps/academorix/landing/scripts/__tests__/live-claims.test.mjs")).toBe(true);
    expect(
      notWalked("apps/academorix/docs/src/internal/product/community-word-lists/pack-ar.md"),
    ).toBe(true);
  });

  it("a claim planted in a walked file's text is reported with its line", () => {
    const planted = "intro\nPrices in AED, no VAT charged.\nend";
    expect(
      claimLines("apps/academorix/docs/src/internal/product/sales/pricing-sheet.md", planted),
    ).toEqual(["apps/academorix/docs/src/internal/product/sales/pricing-sheet.md:2"]);
  });

  it("in a catalogue file, only an operational label's own line is passed over", () => {
    const catalogue = [
      "{",
      '  "console.onb.fees.taxNone": "{country} ülkesinde KDV uygulanmaz.",',
      '  "console.commerce.settings.invoicing.where.noVat": "KDV uygulanmaz",',
      "}",
    ].join("\n");
    expect(claimLines(`${LOCALES_DIR}/tr.json`, catalogue)).toEqual([`${LOCALES_DIR}/tr.json:3`]);
    expect(
      claimLines("apps/academorix/docs/src/internal/product/sales/pricing-sheet.md", catalogue),
    ).toEqual([
      "apps/academorix/docs/src/internal/product/sales/pricing-sheet.md:2",
      "apps/academorix/docs/src/internal/product/sales/pricing-sheet.md:3",
    ]);
  });
});

describe("the landing's VAT words (ACA-3112)", () => {
  /** What each catalogue said before the VAT rule: every one must now fail the walk. */
  const OLD_LANDING: Readonly<Record<string, readonly string[]>> = {
    en: [
      "No VAT charged on Academorix prices.",
      "{{price:plan.pro.month}} a month · no VAT",
      "Academorix prices carry no VAT.",
      "Four plans by capacity, no VAT charged, and a card fee that falls as you grow.",
      "VAT is not currently charged.",
    ],
    ar: [
      "لا تُحتسب ضريبة القيمة المضافة على أسعار Academorix.",
      "في الشهر، دون ضريبة القيمة المضافة",
      "لا نحتسب ضريبة القيمة المضافة على خطط Academorix",
      "حسب السعة، دون احتساب ضريبة القيمة المضافة",
      "أسعار Academorix لا تتضمن ضريبة القيمة المضافة.",
    ],
    ru: [
      "НДС не взимается.",
      "В месяц, НДС не взимается",
      "цены Academorix НДС не включают",
      "в дополнении Academorix НДС нет",
    ],
    es: [
      "Sin IVA en los precios de Academorix",
      "No se cobra IVA sobre los precios de Academorix",
      "en {{currency}}, sin cobrar IVA.",
      "los precios de Academorix no llevan IVA",
    ],
    fr: [
      "Aucune TVA facturée",
      "Pas de TVA sur les prix d'Academorix",
      "Sans TVA",
      "TVA non facturée",
      "ne comporte de TVA",
    ],
    "pt-BR": [
      "Sem cobrança de IVA",
      "Sem IVA nos preços da Academorix",
      "por mês, sem IVA cobrado",
      "Não cobramos IVA nos preços da Academorix",
      "Nenhum IVA é cobrado nos preços",
    ],
    de: [
      "Keine MwSt. berechnet",
      "Auf Academorix-Preise wird keine MwSt. erhoben.",
      "keine Mehrwertsteuer berechnet",
      "{{price:plan.pro.month}} pro Monat · ohne MwSt.",
      "ohne berechnete Mehrwertsteuer",
    ],
    tr: [
      "KDV alınmaz",
      "Academorix fiyatlarına KDV uygulanmaz.",
      "Academorix fiyatlarına KDV eklenmez.",
      "{{price:plan.pro.month}} · KDV yok",
      "Add-on KDV içermez.",
    ],
    fa: [
      "بدون دریافت مالیات بر ارزش افزوده",
      "مالیات بر ارزش افزوده دریافت نمی‌شود.",
      "قیمت‌های Academorix مالیات بر ارزش افزوده ندارد.",
    ],
    fil: [
      "Walang sinisingil na VAT",
      "Walang VAT sa mga presyo ng Academorix",
      "Walang VAT na sinisingil",
    ],
    hi: ["कोई वैट नहीं लगता।", "Academorix की कीमतों पर कोई VAT नहीं।", "कोई वैट नहीं लिया जाता"],
    ur: ["کوئی VAT نہیں لیا جاتا", "VAT چارج نہیں کیا", "VAT وصول نہیں کیا جاتا"],
    bn: ["ভ্যাট নেওয়া হয় না", "Academorix-এর মূল্যে কোনো ভ্যাট নেই।", "কোনো ভ্যাট ধরা হয় না।"],
    ml: ["VAT ഈടാക്കുന്നില്ല.", "Academorix വിലകളിൽ VAT ഇല്ല."],
    "zh-Hans": ["不收取增值税", "Academorix 的价格不收增值税。", "不加收增值税"],
  };

  /** The words the landing says now: the rule, "excluding VAT" and the family sentence. */
  const NEW_LANDING: Readonly<Record<string, readonly string[]>> = {
    en: [
      "Prices exclude VAT; VAT is added where the law requires it.",
      "Prices exclude VAT",
      "{{price:plan.pro.month}} a month · excluding VAT",
      "What families pay is set by your academy and includes any VAT it charges.",
      "No VAT number yet. Invoices go out without VAT.",
    ],
    ar: [
      "الأسعار لا تشمل ضريبة القيمة المضافة؛ تُضاف الضريبة حيث يفرضها القانون",
      "في الشهر، غير شامل ضريبة القيمة المضافة",
      "ما تدفعه الأسر تحدده أكاديميتك ويشمل أي ضريبة قيمة مضافة تفرضها",
    ],
    ru: ["Цены указаны без НДС; НДС добавляется там, где этого требует закон", "В месяц, без НДС"],
    es: [
      "Los precios no incluyen IVA; el IVA se añade donde la ley lo exige",
      "al mes · IVA no incluido",
    ],
    fr: [
      "Les prix s'entendent hors TVA ; la TVA s'ajoute là où la loi l'exige",
      "par mois · hors TVA",
    ],
    "pt-BR": [
      "Os preços não incluem IVA; o IVA é acrescentado onde a lei exige",
      "por mês · IVA não incluído",
    ],
    de: [
      "Preise exklusive Mehrwertsteuer; die Mehrwertsteuer kommt hinzu, wo das Gesetz es verlangt",
      "pro Monat · zzgl. MwSt.",
    ],
    tr: [
      "Fiyatlara KDV dahil değildir; yasanın gerektirdiği yerlerde KDV eklenir",
      "ayda · KDV hariç",
    ],
    fa: [
      "قیمت‌ها بدون مالیات بر ارزش افزوده هستند؛ هر جا قانون لازم بداند، مالیات بر ارزش افزوده اضافه می‌شود",
      "در ماه · بدون مالیات بر ارزش افزوده",
    ],
    fil: [
      "Hindi kasama ang VAT sa mga presyo; may idinadagdag na VAT kung saan ito hinihingi ng batas",
      "kada buwan · labas ang VAT",
    ],
    hi: ["कीमतों में वैट शामिल नहीं है; जहाँ क़ानून की ज़रूरत हो, वहाँ वैट जोड़ा जाता है", "प्रति माह · वैट अलग"],
    ur: [
      "قیمتوں میں VAT شامل نہیں ہے؛ جہاں قانون تقاضا کرے وہاں VAT شامل کیا جاتا ہے",
      "ماہانہ · VAT کے بغیر",
    ],
    bn: ["মূল্যে ভ্যাট অন্তর্ভুক্ত নয়; আইন যেখানে চায়, সেখানে ভ্যাট যোগ হয়", "মাসে · ভ্যাট ছাড়া"],
    ml: ["വിലകളിൽ VAT ഉൾപ്പെടുന്നില്ല; നിയമം ആവശ്യപ്പെടുന്നിടത്ത് VAT ചേർക്കുന്നു", "പ്രതിമാസം · VAT ഒഴികെ"],
    "zh-Hans": ["价格不含增值税；法律要求时加收增值税", "每月 · 不含增值税"],
  };

  const SOURCE =
    "apps/academorix/landing/src/constants/marketing/content/docs/land/pricing.constant.ts";

  it("every language's old landing claim fails the walk, and its new words pass", () => {
    expect(Object.keys(OLD_LANDING).sort()).toEqual(
      Object.keys(LANDING_NO_VAT_CLAIM_BY_LANGUAGE).sort(),
    );
    expect(Object.keys(NEW_LANDING).sort()).toEqual(Object.keys(OLD_LANDING).sort());
    for (const [language, words] of Object.entries(OLD_LANDING))
      for (const word of words)
        expect(claimLines(SOURCE, word), `${language}: ${word}`).toEqual([`${SOURCE}:1`]);
    for (const [language, words] of Object.entries(NEW_LANDING))
      for (const word of words)
        expect(claimLines(SOURCE, word), `${language}: ${word}`).toEqual([]);
  });

  it("the stricter landing patterns hold only in the landing's sources", () => {
    expect(landingPath(SOURCE)).toBe(true);
    expect(
      landingPath(
        "apps/academorix/cms/src/constants/schema-types/sections/land/pricing.constant.ts",
      ),
    ).toBe(true);
    expect(landingPath("apps/academorix/console/src/components/website/policies-drawer.tsx")).toBe(
      false,
    );
    // The product's "No VAT" tax regime label is a fact, not a price claim: only the landing is held to "no VAT".
    expect(
      claimLines("packages/academorix/domain/src/core/commerce/tax.ts", 'name: "No VAT",'),
    ).toEqual([]);
    expect(claimLines(SOURCE, 'name: "No VAT",')).toEqual([`${SOURCE}:1`]);
  });

  it("every landing catalogue says the VAT rule in its own language and carries no old claim", () => {
    for (const lang of LANDING_FILES) {
      const strings = stringsOf(`${LANDING_I18N}/${lang}.json`);
      const rule = strings[LANDING_VAT_RULE];
      expect(rule, `${lang}: the rule sentence`).toBeDefined();
      expect(rule, `${lang}: translated`).not.toBe(LANDING_VAT_RULE);
      const offenders = Object.entries(strings).flatMap(([key, value]) =>
        claimsIn(`${LANDING_I18N}/${lang}.json`, `${key}\n${value}`) ? [key.slice(0, 80)] : [],
      );
      expect(offenders, lang).toEqual([]);
    }
  });
});
