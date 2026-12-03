/**
 * The words of the interim region display on /trust (ACA-3137 wave h2): the `residency` locale namespace
 * of @academorix/domain (`packages/academorix/domain/assets/lang/<locale>/residency.json`). English and
 * Arabic are written; every other landing language reads English until it is translated.
 */
import type { ResidencyWords } from "@academorix/domain";
import ar from "@academorix/domain/locales/ar/residency.json";
import en from "@academorix/domain/locales/en/residency.json";

/** English: the fallback for any word a language does not have yet. */
export const RESIDENCY_WORDS_EN: ResidencyWords = en;

/** The namespace's words in `locale` (English where the language has none yet). */
export function residencyWordsFor(locale: string): ResidencyWords {
  return locale === "ar" ? ar : en;
}
