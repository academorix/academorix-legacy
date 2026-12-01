import { machineTranslatedLocales, type LocaleSet } from "../define-locales";
import { legalTextKeys, type LegalTexts } from "./check";
import { legalCandidates, type LegalReview } from "./legal-detector";

/*
 * Native review packs (ACA-2753; CTO Idris, 29 Nov 2026). One CSV per language whose review record
 * says it is not native-read (`definitions/locales.ts`: "machine", or nothing recorded; the same
 * set `machineTranslatedLocales` names), so a native reader can approve or correct what the reader
 * of that language sees today: every catalogue key of the product (console, mobile, shared) and
 * every string of the landing. Legal, consent and hosting-claim rows come first: they are the ones
 * the English fallback hides (`legalTextWords` "approved").
 *
 * Pure functions: `scripts/review-pack.mjs` reads the repo and writes the files, the tests drive
 * these directly with fixtures. Nothing here reads a file, the network or a clock, so the same
 * tree gives the same bytes. The classes of text come from the classifiers the repo already has:
 * `check.config.json` `legalTexts` and `fallbackToEnglish` and the family consent keys
 * (`@academorix/domain`) for the product, `legal-detector.json` for what looks legal and is not
 * listed, and `LANDING_LEGAL_TEXTS` (apps/academorix/landing `legal-text.ts`) for the landing; never the wording.
 */

type Catalog = Readonly<Record<string, string>>;

/** What a row is: the legal-and-consent kinds first, then ordinary interface text. */
export const REVIEW_KINDS = ["legal", "consent", "hosting_claim", "ui"] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

/**
 * The columns of a pack, in order. A reviewer fills `review_status` (and, when correcting,
 * `current_translation`); the other four never change.
 */
export const REVIEW_COLUMNS = [
  "key",
  "english_source",
  "current_translation",
  "where_shown",
  "kind",
  "review_status",
] as const;

/**
 * What a row says when the tool writes it: "machine" (a machine translation is shown, a native
 * reader has not read it) or "english_shown" (the reader sees the approved English: the row's kind
 * is held back until a native review, or the language has no words of its own for it). A reviewer
 * then writes "approved" or "corrected".
 */
export type ReviewStatus = "machine" | "english_shown";
/** What a reviewer writes in `review_status`. */
export const SIGN_OFF_STATUSES = ["approved", "corrected"] as const;

export interface ReviewRow {
  key: string;
  englishSource: string;
  /** Empty when the reader sees the English (no translation of its own in the tree). */
  currentTranslation: string;
  /** Surface and route, for example `console · /settings`. */
  whereShown: string;
  kind: ReviewKind;
  reviewStatus: ReviewStatus;
}

/** Plain code-unit order: the same on every machine, whatever the locale. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const rank = (kind: ReviewKind): number => REVIEW_KINDS.indexOf(kind);

/** Rows in pack order: legal, consent, hosting claims, then ordinary text; by key inside a kind. */
export function sortRows(rows: readonly ReviewRow[]): ReviewRow[] {
  return [...rows].sort((a, b) => rank(a.kind) - rank(b.kind) || compare(a.key, b.key));
}

/**
 * The languages that get a pack: those whose review record is not native, in code order. Read from
 * the records (`machineTranslatedLocales`), never listed here: a language leaves this list the day
 * its native review is recorded.
 */
export function reviewLocales<L extends string>(records: LocaleSet<L>): L[] {
  return machineTranslatedLocales(records).sort(compare);
}

/** One field of a CSV row (RFC 4180): quoted when it holds a comma, a quote, a line break or edge space. */
function csvField(value: string): string {
  const text = value.replace(/\r\n?/g, "\n");
  return /[",\n]|^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The CSV of rows in the order given: header, then one line per row, LF line endings, no BOM. */
export function toCsv(rows: readonly ReviewRow[]): string {
  const lines = [REVIEW_COLUMNS.join(",")];
  for (const r of rows)
    lines.push(
      [r.key, r.englishSource, r.currentTranslation, r.whereShown, r.kind, r.reviewStatus]
        .map(csvField)
        .join(","),
    );
  return `${lines.join("\n")}\n`;
}

/**
 * The status and words of a row. Legal, consent and hosting text fails closed: in every language
 * of a pack (no native review recorded) the reader sees the English, so the row says
 * "english_shown" and carries whatever machine words are held back (none when the tree has none).
 * Ordinary text shows its translation: "machine" with the words, or "english_shown" and empty
 * when the language has none.
 */
function statusOf(
  kind: ReviewKind,
  english: string,
  translation: string | undefined,
): Pick<ReviewRow, "currentTranslation" | "reviewStatus"> {
  if (kind !== "ui")
    return {
      currentTranslation: translation === undefined || translation === english ? "" : translation,
      reviewStatus: "english_shown",
    };
  if (translation === undefined) return { currentTranslation: "", reviewStatus: "english_shown" };
  return { currentTranslation: translation, reviewStatus: "machine" };
}

// ---------------------------------------------------------------------------------------------
// Product catalogues (console, mobile, shared)
// ---------------------------------------------------------------------------------------------

/** The classifiers of the product catalogues: all read from the repo's own check files. */
export interface ProductRules {
  /** `check.config.json` `legalTexts`: legal and consent keys by pattern and by key. */
  legal: Pick<LegalTexts, "patterns" | "keys" | "except">;
  /** `check.config.json` `fallbackToEnglish`: hosting texts by key and by English pattern. */
  hosting: { keys: readonly string[]; pattern: string | null };
  /** `legal-detector.json`: what looks legal and is cleared (allow) or held (except). */
  detector: LegalReview;
  /** The family consent's own keys (`FAMILY_CONSENT_WORDING_KEYS`): consent, whatever else names them. */
  consentKeys: readonly string[];
}

/** Why `key` is legal text: the reason of its listed key, else of the first pattern that matches. */
export function legalReason(key: string, legal: ProductRules["legal"]): string | null {
  if (Object.hasOwn(legal.keys, key)) return legal.keys[key] ?? null;
  for (const p of legal.patterns) if (new RegExp(p.match).test(key)) return p.why;
  return null;
}

/** A reason that opens with "consent" (the repo's own wording: "consent: …", "consent notice: …") names a consent. */
const isConsentReason = (why: string | null): boolean => why !== null && /^consent/i.test(why);

/**
 * The kind of every source key. A key `legalTexts` names is legal, or consent when its reason says
 * consent (or it is a family consent key); a key `fallbackToEnglish` names (or whose English names
 * Doha) is a hosting claim; a key the detector flags that is neither cleared nor held is legal;
 * every other key is ordinary text.
 */
export function productKinds(source: Catalog, rules: ProductRules): Map<string, ReviewKind> {
  const kinds = new Map<string, ReviewKind>();
  const legalKeys = new Set(legalTextKeys(source, rules.legal));
  const hostingKeys = new Set(rules.hosting.keys);
  const hostingPattern = rules.hosting.pattern === null ? null : new RegExp(rules.hosting.pattern);
  const consent = new Set(rules.consentKeys);
  const allowed = new Set(rules.detector.allow.flatMap((g) => g.keys));
  const flagged = new Set(
    legalCandidates(source).filter(
      (k) => !allowed.has(k) && !Object.hasOwn(rules.detector.except, k),
    ),
  );
  for (const [key, english] of Object.entries(source)) {
    let kind: ReviewKind = "ui";
    if (consent.has(key)) kind = "consent";
    else if (legalKeys.has(key))
      kind = isConsentReason(legalReason(key, rules.legal)) ? "consent" : "legal";
    else if (hostingKeys.has(key) || (hostingPattern?.test(english) ?? false))
      kind = "hosting_claim";
    else if (flagged.has(key)) kind = "legal";
    kinds.set(key, kind);
  }
  return kinds;
}

/** The surface a key belongs to, by its first segment (`console.`, `mobile.`, `ops.`; the rest is shared). */
export function surfaceOf(key: string): "console" | "mobile" | "ops" | "shared" {
  const head = key.split(".", 1)[0];
  return head === "console" || head === "mobile" || head === "ops" ? head : "shared";
}

/** How a source file shows up in `where_shown`: its route when it is a route file, else the file. */
export function placeOf(file: string): string {
  const route = (rest: string, groups: boolean): string => {
    const parts = rest
      .replace(/\.tsx?$/, "")
      .split("/")
      .filter((p) => p !== "index" && !(groups && /^\(.*\)$/.test(p)));
    return `/${parts.join("/")}`;
  };
  if (file.startsWith("apps/academorix/console/src/routes/"))
    return route(file.slice("apps/academorix/console/src/routes/".length), false);
  if (file.startsWith("apps/academorix/mobile/src/app/"))
    return route(file.slice("apps/academorix/mobile/src/app/".length), true);
  return `${file} (component)`;
}

/** At most this many places are named for a key; the rest are counted. */
const MAX_PLACES = 3;

/** `surface · place, place …` for a key, from the source files that pass it to `t()`. */
export function whereShown(key: string, files: readonly string[] | undefined): string {
  const surface = surfaceOf(key);
  if (!files || files.length === 0) return `${surface} · key built at run time`;
  const places = [...new Set(files.map(placeOf))].sort(compare);
  const routes = places.filter((p) => !p.endsWith("(component)"));
  // A route file is where a person is; a component is only named when no route file uses the key.
  const named = routes.length > 0 ? routes : places;
  const parts = named.slice(0, MAX_PLACES);
  const more = named.length - parts.length;
  return `${surface} · ${parts.join(", ")}${more > 0 ? ` (+${more} more)` : ""}`;
}

/** The rows of one language's product catalogue: every key of the English source. */
export function productRows(
  source: Catalog,
  catalog: Catalog,
  kinds: ReadonlyMap<string, ReviewKind>,
  usage: Readonly<Record<string, readonly string[]>>,
): ReviewRow[] {
  return Object.entries(source).map(([key, english]) => {
    const kind = kinds.get(key) ?? "ui";
    return {
      key,
      englishSource: english,
      ...statusOf(kind, english, Object.hasOwn(catalog, key) ? catalog[key] : undefined),
      whereShown: whereShown(key, Object.hasOwn(usage, key) ? usage[key] : undefined),
      kind,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Landing dictionaries (keyed by the English text)
// ---------------------------------------------------------------------------------------------

/** One string of the landing's content snapshot (`landingStrings` of apps/academorix/landing `legal-strings.ts`). */
export interface LandingString {
  /** The landing key (`page.trust.sections[2:dataResidency].map.arcLabel`). */
  key: string;
  text: string;
  /** Inside a pinned legal page. */
  pinned: boolean;
  /** Tagged a hosting claim by its landing key. */
  hostingClaim: boolean;
  /** Legal text by any rule, a hosting text (the English names Doha) included. */
  legal: boolean;
}

/** The landing side of a run: its strings, its classifier, and each language's dictionary by file code. */
export interface LandingInput {
  strings: readonly LandingString[];
  /** `isLandingLegalKey`: the key is legal or consent text (`LANDING_LEGAL_TEXTS`). */
  isLegalKey(key: string): boolean;
  /** Why a legal landing key is legal (the reason of its pattern or key), when it is. */
  legalReason(key: string): string | null;
  /** `public/i18n/<code>.json` `strings`, by the file's code (lower case: `pt-br`, `zh-hans`). */
  dictionaries: Readonly<Record<string, Catalog>>;
}

/** The text of a landing key's document: `page "trust"`, or the site-wide roots. */
export function landingPlace(key: string): string {
  if (key === "siteSettings" || key.startsWith("siteSettings.")) return "site settings, every page";
  if (key === "navigation" || /^navigation[.[]/.test(key)) return "navigation, every page";
  const m = /^([A-Za-z]+)\.([^.[]+)/.exec(key);
  return m ? `${m[1]} "${m[2]}"` : key;
}

/** A landing text with its kind and place, before a language's dictionary is looked up. */
export interface LandingEntry {
  key: string;
  text: string;
  kind: ReviewKind;
  where: string;
}

/**
 * The landing's rows without a language. A legal or consent key, a tagged hosting claim and a
 * hosting text each get a row of their own (the fallback to English is decided per key). Ordinary
 * text is one row per English text, whatever the places it sits at: the dictionary translates the
 * text, so a correction applies everywhere it is used.
 */
export function landingEntries(
  landing: Pick<LandingInput, "strings" | "isLegalKey" | "legalReason">,
): LandingEntry[] {
  const out: LandingEntry[] = [];
  const ordinary = new Map<string, string[]>();
  for (const s of [...landing.strings].sort((a, b) => compare(a.key, b.key))) {
    if (s.pinned || landing.isLegalKey(s.key)) {
      const consent = !s.pinned && isConsentReason(landing.legalReason(s.key));
      out.push({
        key: s.key,
        text: s.text,
        kind: consent ? "consent" : "legal",
        where: landingPlace(s.key),
      });
    } else if (s.legal || s.hostingClaim) {
      out.push({ key: s.key, text: s.text, kind: "hosting_claim", where: landingPlace(s.key) });
    } else {
      const keys = ordinary.get(s.text);
      if (keys) keys.push(s.key);
      else ordinary.set(s.text, [s.key]);
    }
  }
  for (const [text, keys] of ordinary) {
    const first = keys[0] ?? text;
    const more = keys.length - 1;
    out.push({
      key: first,
      text,
      kind: "ui",
      where: `${landingPlace(first)}${more > 0 ? ` (+${more} more places)` : ""}`,
    });
  }
  return out;
}

/** The rows of one language's landing dictionary (`undefined`: no dictionary, the page reads in English). */
export function landingRows(
  entries: readonly LandingEntry[],
  dictionary: Catalog | undefined,
): ReviewRow[] {
  return entries.map((e) => ({
    key: `landing:${e.key}`,
    englishSource: e.text,
    ...statusOf(
      e.kind,
      e.text,
      dictionary && Object.hasOwn(dictionary, e.text) ? dictionary[e.text] : undefined,
    ),
    whereShown: `landing · ${e.where}`,
    kind: e.kind,
  }));
}

// ---------------------------------------------------------------------------------------------
// The packs
// ---------------------------------------------------------------------------------------------

export interface PackInput<L extends string = string> {
  /** The review records: `ACADEMORIX_LOCALES`. */
  records: LocaleSet<L>;
  /** The English catalogue (`locales/en.json`). */
  source: Catalog;
  /** Each language's catalogue by record code; a language without one reads all English. */
  catalogs: Readonly<Record<string, Catalog>>;
  rules: ProductRules;
  /** Catalogue key → repo-relative source files that pass it to `t()`. */
  usage: Readonly<Record<string, readonly string[]>>;
  landing?: LandingInput;
  /** Only these languages (each must be one that gets a pack). */
  only?: readonly string[];
}

export interface ReviewPack {
  locale: string;
  rows: ReviewRow[];
  csv: string;
}

export interface PackSet {
  packs: ReviewPack[];
  /** `README.md` for the reviewers. */
  readme: string;
}

/** The record code a landing file's code stands for (`pt-br` → `pt-BR`): the same letters in any case. */
export function recordCodeOf(file: string, codes: readonly string[]): string | undefined {
  return codes.find((c) => c.toLowerCase() === file.toLowerCase());
}

/** The packs for every language whose review record is not native, and the reviewers' README. */
export function buildPacks<L extends string>(input: PackInput<L>): PackSet {
  const targets = reviewLocales(input.records);
  const have = new Set<string>(targets);
  const wanted = new Set<string>(input.only ?? targets);
  for (const code of wanted)
    if (!have.has(code))
      throw new Error(
        `"${code}" gets no review pack: its review record is native, or it is not a language of the records (packs: ${targets.join(", ")})`,
      );
  const kinds = productKinds(input.source, input.rules);
  const entries = input.landing ? landingEntries(input.landing) : [];
  const dictionaries = new Map<string, Catalog>();
  for (const [file, dict] of Object.entries(input.landing?.dictionaries ?? {})) {
    const code = recordCodeOf(file, input.records.codes);
    if (code === undefined)
      throw new Error(`landing dictionary "${file}" matches no language of the review records`);
    dictionaries.set(code, dict);
  }
  const packs = targets
    .filter((code) => wanted.has(code))
    .map((locale) => {
      const rows = sortRows([
        ...productRows(input.source, input.catalogs[locale] ?? {}, kinds, input.usage),
        ...landingRows(entries, dictionaries.get(locale)),
      ]);
      return { locale, rows, csv: toCsv(rows) };
    });
  return { packs, readme: readmeFor(packs, input.records) };
}

// ---------------------------------------------------------------------------------------------
// README
// ---------------------------------------------------------------------------------------------

/** The reviewers' README: how to read a pack, mark a row, and what ends the English fallback. */
export function readmeFor(
  packs: readonly Pick<ReviewPack, "locale" | "rows">[],
  records: Pick<LocaleSet, "get" | "isLocale">,
): string {
  const table = packs.map((p) => {
    const count = (k: ReviewKind) => p.rows.filter((r) => r.kind === k).length;
    const shown = p.rows.filter((r) => r.reviewStatus === "english_shown").length;
    const label = records.isLocale(p.locale) ? records.get(p.locale).label : p.locale;
    return `| ${p.locale} | ${label} | ${p.rows.length} | ${count("legal")} | ${count("consent")} | ${count("hosting_claim")} | ${count("ui")} | ${shown} |`;
  });
  return `${[
    "# Native review packs",
    "",
    "One CSV per language whose review record is not native: a native reader of that language",
    "approves or corrects the words the product and the landing show, or should show, in it.",
    "This file and the CSVs are generated (`pnpm --filter @academorix/i18n review-pack`); do not",
    "edit this README, edit a copy of a CSV.",
    "",
    "## Columns",
    "",
    "| Column | Meaning |",
    "| --- | --- |",
    "| `key` | The catalogue key (`console.…`, `mobile.…`, shared keys) or `landing:` and the landing key of the text. |",
    "| `english_source` | The approved English. |",
    "| `current_translation` | The language's words in the tree. Empty when it has none; a `legal`, `consent` or `hosting_claim` row can carry machine words that are held back while the English shows. |",
    '| `where_shown` | The surface and where it is used: `console · /settings`, `mobile · /security`, `landing · page "trust"`. A text with no direct use is built at run time; a landing text used in several places names the first. |',
    "| `kind` | `legal`, `consent`, `hosting_claim` or `ui`. |",
    "| `review_status` | What the row says now (below); you change it. |",
    "",
    "Rows come in this order: `legal`, `consent`, `hosting_claim`, then `ui`; by key inside a kind.",
    "The first three kinds are the ones the English fallback hides today: a language with no native",
    "review recorded shows the approved English for them. A `ui` row keeps its translation either way.",
    "",
    "## Marking a row",
    "",
    "Change only `review_status`, and `current_translation` when you correct. Keep the other columns",
    "as they are, and keep the header.",
    "",
    "| `review_status` | Meaning |",
    "| --- | --- |",
    "| `machine` | As generated: the reader sees the machine translation in `current_translation`; nobody has read it. |",
    "| `english_shown` | As generated: the reader sees the approved English, because the row is `legal`, `consent` or `hosting_claim`, or because the language has no words of its own for it. |",
    "| `approved` | You read `current_translation` and it is right as it is. Only for a row that has words in it. |",
    "| `corrected` | You replaced `current_translation` with the right words, or wrote them where it was empty. |",
    "",
    "Leave a row you did not read as it is. Keep ICU placeholders (`{name}`, `{count, plural, …}`)",
    "exactly as in the English. For `legal`, `consent` and `hosting_claim` rows the words are the",
    "ones a person agrees to or relies on: write them only if you can sign them off.",
    "Open the file as UTF-8 (in Excel: Data, From Text/CSV, 65001). Return it with the same name.",
    "",
    "## What a sign-off does",
    "",
    "The English fallback ends language by language, not row by row. The review record sits in",
    "`packages/figentra/i18n/src/core/definitions/locales.ts` (`review`: `machine` or `native`, with the",
    "reader named in `reviewNote`). Today every reader of legal, consent and hosting text (the",
    "catalogue check, the landing, the studio seed) asks that record for the whole language, so a",
    "language shows its own words for those rows only once its record says `native`. When every",
    "row you read is `approved` or `corrected`, the owner records your review for the language: the",
    "approved and corrected words go into the catalogue and the landing dictionary, `review` becomes",
    "`native`, and this tool stops writing the language's pack. Until then the English is shown,",
    "whatever the sheet says.",
    "",
    "## Languages in this run",
    "",
    "| Code | Language | Rows | legal | consent | hosting_claim | ui | English shown |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...table,
    "",
  ].join("\n")}`;
}
