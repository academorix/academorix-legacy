/**
 * Legal and consent text on the landing fails closed (CTO rulings of 29 Nov 2026, ACA-2837): a
 * language shows its own words for it only when `@academorix/i18n` records a native review for it
 * (`definitions/locales.ts`, `legalTextWords` "own"); in every other language (review "machine" or
 * nothing recorded) the visitor reads the approved English text. Ordinary copy keeps its
 * translation whatever the mark.
 *
 * The product catalogues name their legal texts by key (`check.config.json` `legalTexts`). The
 * landing's dictionaries (`public/i18n/<code>.json`, `content/{ar,ru}`) are keyed by the English
 * text instead, and the same words ("On", "Back", "Choose") are ordinary copy in one place and
 * part of a consent in another, so this adapter names the landing's legal texts by where they sit:
 * a field path, the landing key, built the same way for a dataset document, the snapshot and the
 * seed (`landingKey`):
 *
 *   <root>.<field>.<field>…   root: `<type>.<slug>` for a document, `siteSettings`, `navigation`;
 *                            an array item adds `[<index>]`, or `[<index>:<_type>]` when it has one.
 *
 * `LANDING_LEGAL_TEXTS` has the shape of `legalTexts` (patterns, keys, except, each with its
 * reason). A pinned legal page (`./legal-pin.ts`: every legal document, the /legal index, the v2.2
 * Trust Center) is legal text as a whole: `dictionaryFor` (`./translate.ts`) drafts it with no
 * translation in such a language. Which languages: read from the review records on every call,
 * never a list here, so a language goes native on the landing by itself once its review is
 * recorded. The CI check is `scripts/land-legal.test.mjs` (with the shared legal-text detector of
 * `@academorix/i18n`, `legal-detector.json` `landing`).
 */
import { legalTextWords, type LocaleSet } from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import { DEFAULT_LOCALE, LOCALES, LOCALE_META, isLocale, type Locale } from "../../i18n/locale";

/** Whose words a language shows for legal and consent text: its own, or the approved English. */
export type LegalWords = "own" | "approved";

/** The part of a locale set this adapter reads (a test passes a set with a record dropped). */
export type ReviewRecords = Pick<LocaleSet, "isLocale" | "get">;

/**
 * Whose words `locale` (a landing locale, `lib/i18n/locale.ts`) shows for legal and consent text,
 * from its review record (`LOCALE_META[locale].htmlLang` is the record's code). An unknown code, or
 * one with no record, reads as "approved": fail closed.
 */
export function legalWordsOf(
  locale: string,
  records: ReviewRecords = ACADEMORIX_LOCALES,
): LegalWords {
  if (!isLocale(locale)) return "approved";
  const code = LOCALE_META[locale].htmlLang;
  return records.isLocale(code) ? legalTextWords(records.get(code)) : "approved";
}

/** One rule of `LANDING_LEGAL_TEXTS`: a landing key pattern and why it is legal text. */
export interface LandingLegalPattern {
  match: string;
  why: string;
}

/** The landing's legal and consent texts by landing key: the `legalTexts` shape. */
export interface LandingLegalTexts {
  why: string;
  patterns: readonly LandingLegalPattern[];
  /** Landing key → why. */
  keys: Readonly<Record<string, string>>;
  /** Landing key → the ruling that puts it in every language. */
  except: Readonly<Record<string, string>>;
  /**
   * A text that says where academy data is hosted, wherever it sits, by its English: the same
   * pattern as `check.config.json` `fallbackToEnglish.pattern` (ACA-2125, the CTO ruling of 29 Nov
   * 2026: hosting texts stay English in every language with no native review recorded;
   * `scripts/land-legal.test.mjs` holds the two equal).
   */
  hosting: LandingLegalPattern;
}

export const LANDING_LEGAL_TEXTS: LandingLegalTexts = {
  why: "legal text: approved language until counsel/native sign-off (CTO rulings of 29 Nov 2026, ACA-2837). In a language with no native review recorded, each landing key below shows the English document's text; the dictionaries carry no entry used only there.",
  patterns: [
    {
      match: "^siteSettings\\.(?:consent|states\\.consent)\\.",
      why: "consent: the cookie and analytics consent banner, its preferences sheet, the saved note and the footer's Privacy choices: what a visitor agrees to (the platform's consent.* keys)",
    },
    {
      match:
        "\\.(?:forms?|booking)\\.(?:[A-Za-z]+\\.){0,2}(?:consent|consentError|consentName|privacy|privacyLink|privacyNote)(?:\\.|$)",
      why: "consent: the permission a visitor gives on a form (the tick-box line, its name, the error that asks for it) and the privacy line beside it",
    },
    {
      match: "\\[\\d+:(?:dpaRequest|subProcessorTable)\\]\\.",
      why: "DPA: the Trust centre's data processing agreement section (controller and processor, what the DPA commits to) and its sub-processor list (DPA Annex C)",
    },
    {
      match: "\\[\\d+:(?:aoSignHero|aoSignRecord)\\]\\.(?:doc|form)\\.(?:body|agree)$",
      why: "consent wording: the participation consent a guardian signs in the e-signatures example, in the first person (I agree, I've read the form and agree)",
    },
    {
      match: "\\[\\d+:aoAdsConsent\\]\\.quote$",
      why: "consent wording: the ad-measurement consent an adult reads and agrees to, quoted as it is recorded in the consent ledger",
    },
    {
      match: "^siteSettings\\.notices\\.legalDraft(?:Title|Body)$",
      why: "legal notice: a legal document under review, and the English version prevails",
    },
  ],
  keys: {},
  except: {},
  hosting: {
    match: "\\bDoha\\b",
    why: "data hosting: where academy data is hosted (Google Cloud in Doha, Qatar; DPA v1.0 section 8)",
  },
};

const PATTERNS = LANDING_LEGAL_TEXTS.patterns.map((p) => new RegExp(p.match));
const HOSTING = new RegExp(LANDING_LEGAL_TEXTS.hosting.match);

/** Whether an English text says where academy data is hosted (`LANDING_LEGAL_TEXTS.hosting`). */
export function isHostingText(english: unknown): boolean {
  return typeof english === "string" && HOSTING.test(english);
}

/** Whether the string at landing key `key` is legal or consent text (`LANDING_LEGAL_TEXTS`). */
export function isLandingLegalKey(key: string): boolean {
  if (Object.hasOwn(LANDING_LEGAL_TEXTS.except, key)) return false;
  return Object.hasOwn(LANDING_LEGAL_TEXTS.keys, key) || PATTERNS.some((re) => re.test(key));
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The landing key of an array item: `[<index>]`, or `[<index>:<_type>]` when it has a type. */
export function itemKey(parent: string, index: number, item: unknown): string {
  const type = isRecord(item) && typeof item._type === "string" ? `:${item._type}` : "";
  return `${parent}[${index}${type}]`;
}

/** The landing key of a field. */
export function fieldKey(parent: string, field: string): string {
  return parent ? `${parent}.${field}` : field;
}

/** The landing key root of the site settings. */
export const SITE_SETTINGS_ROOT = "siteSettings";

/** The landing key root of the navigation. */
export const NAVIGATION_ROOT = "navigation";

/** The landing key root of a document (`page.trust`), as the seed and the loader name it. */
export function docRoot(doc: { _type: string; slug: string }): string {
  return `${doc._type}.${doc.slug}`;
}

/** The English twin of a translated array item: the item with the same `_key`, else the same index. */
function twinOf(english: unknown, index: number, item: unknown): unknown {
  if (!Array.isArray(english)) return undefined;
  const key = isRecord(item) && typeof item._key === "string" ? item._key : null;
  if (key !== null) {
    const same = english.find((e) => isRecord(e) && e._key === key);
    if (same !== undefined) return same;
  }
  return english[index];
}

/** Whether the value at `key` shows its English twin `en`: a legal landing key, or a hosting text. */
function showsEnglish(key: string, en: unknown): boolean {
  return en !== undefined && (isLandingLegalKey(key) || isHostingText(en));
}

/** Puts the English value at every legal landing key and hosting text under `key` into `node`, in place. */
function overlay(node: unknown, english: unknown, key: string): void {
  if (Array.isArray(node)) {
    node.forEach((item, i) => {
      const k = itemKey(key, i, item);
      const en = twinOf(english, i, item);
      if (showsEnglish(k, en)) node[i] = structuredClone(en);
      else overlay(item, en, k);
    });
    return;
  }
  if (!isRecord(node)) return;
  for (const [field, child] of Object.entries(node)) {
    const k = fieldKey(key, field);
    const en = isRecord(english) ? english[field] : undefined;
    if (showsEnglish(k, en)) node[field] = structuredClone(en);
    else overlay(child, en, k);
  }
}

/**
 * `localized` (a document, the site settings: drafted by a dictionary or read from the dataset in
 * `locale`) with the English text of `english` (the same value in English) at every legal landing
 * key under `root` and for every hosting text, when `locale` shows the approved English for legal text. Unchanged (the same
 * object) in English and in a language with a native review recorded (Arabic).
 */
export function withLegalEnglish<T>(
  localized: T,
  english: unknown,
  root: string,
  locale: string,
  records: ReviewRecords = ACADEMORIX_LOCALES,
): T {
  if (locale === DEFAULT_LOCALE || legalWordsOf(locale, records) === "own") return localized;
  const out = structuredClone(localized);
  overlay(out, english, root);
  return out;
}

/**
 * The attributes of an element that holds legal or consent text in `locale`: in a language that
 * shows the approved English, `lang="en"` and `dir="ltr"` (an element with `dir` is isolated from
 * the text around it, so the English reads in order inside a right-to-left page); none in English
 * or in a language with a native review recorded.
 */
export function legalLangAttrs(
  locale: string,
  records: ReviewRecords = ACADEMORIX_LOCALES,
): { lang?: "en"; dir?: "ltr" } {
  if (locale === DEFAULT_LOCALE || legalWordsOf(locale, records) === "own") return {};
  return { lang: "en", dir: "ltr" };
}

/**
 * The landing locales that show the approved English for legal and consent text, read from the
 * review records (every locale but English with no native review recorded): today all but English
 * and Arabic. Never a list: a language leaves it once its native review is recorded.
 */
export function machineLandingLocales(records: ReviewRecords = ACADEMORIX_LOCALES): Locale[] {
  return LOCALES.filter((l) => l !== DEFAULT_LOCALE && legalWordsOf(l, records) === "approved");
}
