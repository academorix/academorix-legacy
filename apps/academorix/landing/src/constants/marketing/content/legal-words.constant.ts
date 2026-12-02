/**
 * Whose words a landing language shows for legal and consent text, read from the review records of
 * `@academorix/i18n` (CTO rulings of 29 Nov 2026, ACA-2837): its own with a native review recorded,
 * the approved English otherwise (fail closed). The small part of `./legal-text.constant.ts` that a client
 * component needs (`components/land/util/legal-lang.tsx`, the consent banner): it carries none of
 * the landing's legal keys or hosting-claim tags, so they stay out of the browser's bundle.
 * `./legal-text.constant.ts` re-exports every name here.
 */
import { legalTextWords, type LocaleSet } from "@academorix/i18n";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_META,
  isLocale,
  type Locale,
} from "../../../functions/i18n/locale.function";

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

/**
 * The attributes of an element that holds legal or consent text in `locale`: in a language that
 * shows the approved English, `lang="en"` and `dir="ltr"` (an element with `dir` is isolated from
 * the text around it, so the English reads in order inside a right-to-left page); none in English
 * or in a language with a native review recorded. Put them on the element that holds the words
 * only, never on a control or a form row: a check box keeps the page's direction.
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
