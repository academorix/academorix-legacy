import { SITE_LOCALE_INFO, type SiteLocaleInfo } from "@academorix/domain";

import type { WordLocale } from "./words-text.function";

/*
 * What the Ops Website screens know about each of the fifteen languages: the domain's one table
 * (`SITE_LOCALE_INFO`: names in their own script, direction, plural forms, whether the language is
 * Beta). Kept apart from `words-text.ts` so the pure helpers and their unit tests need no package
 * build; the screens import this file.
 */

export const languageInfo = (l: WordLocale): SiteLocaleInfo => SITE_LOCALE_INFO[l];

/** The language in its own script, as a visitor sees it in the switcher (never a flag). */
export const nativeName = (l: WordLocale): string => SITE_LOCALE_INFO[l].nativeName;

/** The direction a language's field is written in. */
export const dirOfLocale = (l: WordLocale): "ltr" | "rtl" => SITE_LOCALE_INFO[l].dir;

export const isRtl = (l: WordLocale): boolean => SITE_LOCALE_INFO[l].dir === "rtl";

/** Not yet read by a native reader (the domain's flag; a recorded read in Ops overrides it). */
export const isBetaByDefault = (l: WordLocale): boolean => SITE_LOCALE_INFO[l].beta;

/** The plural forms a language's phrases must hold, for the "needs the many form" wording. */
export const pluralFormsOf = (l: WordLocale): readonly string[] =>
  SITE_LOCALE_INFO[l].pluralRequired;
