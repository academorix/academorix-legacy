/**
 * The compare pages' one reader of the Academorix column (ACA-3056, ACA-3094): the column of
 * `src/constants/marketing/content/compare-column.constant.ts` in a page's language, with today's
 * sign-up state and its price and plan tokens filled. Server only.
 *
 * - Words: the column's own copy table first (`COMPARE_COLUMN_AR`, Arabic; ACA-3094 moved it out of
 *   the flat `public/i18n/ar.json` so that catalogue stays at its baseline), then the locale's
 *   dictionary, read from its static asset like every other page's (`loadDictionary`, never the
 *   TypeScript dictionaries: ACA-2031), for the strings it already translates ("Yes", "Coming",
 *   the plan names); English needs none, and a string neither has stays English.
 * - Sign-up: open unless the public catalogue says `signup.inviteOnly` (the switch the content
 *   loader's sign-up gate reads); the trial line follows it.
 * - Tokens: `withPriceTokens`, after translation, in the currency a server render of the locale
 *   opens in, from the public catalogue (the price book in code when it does not answer).
 */
import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  BUILD_FACTS,
  ENGLISH_WORDS,
  academorixColumn,
  type AcademorixColumn,
  type ColumnFacts,
  type Words,
} from "@/src/constants/marketing/content/compare-column.constant";
import { loadDictionary } from "@/src/constants/marketing/content/dictionaries.constant";
import { COMPARE_COLUMN_AR } from "@/src/constants/marketing/content/compare-words.constant";
import { getCatalogue, withPriceTokens } from "@/src/constants/website/catalogue.constant";

/** The column's own words per language (Arabic today; any other reads its dictionary, then English). */
const OWN_WORDS: Partial<Record<Locale, Readonly<Record<string, string>>>> = {
  ar: COMPARE_COLUMN_AR,
};

/** The locale's words: the column's own table, then its dictionary, then English. */
async function wordsOf(locale: Locale): Promise<Words> {
  if (locale === "en") return ENGLISH_WORDS;
  const own = OWN_WORDS[locale] ?? {};
  const strings = (await loadDictionary(locale))?.strings ?? {};
  return (english) => own[english] ?? strings[english] ?? english;
}

/** The facts of this render: the build's store listings, the catalogue's sign-up switch. */
async function renderFacts(): Promise<ColumnFacts> {
  const { catalogue } = await getCatalogue();
  return { ...BUILD_FACTS, signupOpen: catalogue?.signup?.inviteOnly !== true };
}

/** The Academorix column every compare page prints, in `locale`, tokens filled. */
export async function getAcademorixColumn(locale: Locale): Promise<AcademorixColumn> {
  const [facts, words] = await Promise.all([renderFacts(), wordsOf(locale)]);
  return withPriceTokens(academorixColumn(facts, locale, words), locale);
}
