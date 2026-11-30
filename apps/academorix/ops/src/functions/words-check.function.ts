import {
  blockingWordProblem,
  checkPlatformWord,
  missingLocales,
  SITE_WORD_LIMITS,
  wordLength,
  wordNeeds,
  type SiteWordCheck,
  type SiteWordKind,
} from "@academorix/domain";

import { WORD_LOCALES, type WordLocale } from "./words-text.function";

/*
 * The rules a phrase's words must meet are the domain's (`site-words.ts`): the same functions the
 * server runs on every catalogue edit, so the screen shows what the server will accept. This file
 * only adapts them for the screen: the limits of a kind, what blocks a send, what is missing.
 */

type PerLocale<T> = Readonly<Record<WordLocale, T>>;

/** The kind's default ceiling, for a phrase the server gave no limit for. */
export const limitsOf = (kind: SiteWordKind): PerLocale<number> => SITE_WORD_LIMITS[kind];

/**
 * Every problem of a phrase's words, one per language and rule. Placeholders, markup, links and an
 * empty English are the domain's rules; the length is measured against the phrase's own limits
 * (the server stores one per phrase and per language, which can be above the kind's default).
 */
export function checksOf(
  key: string,
  kind: SiteWordKind,
  text: PerLocale<string>,
  limits: PerLocale<number>,
): SiteWordCheck[] {
  const rules = checkPlatformWord(key, kind, text).filter((c) => c.problem !== "too_long");
  const long: SiteWordCheck[] = [];
  for (const locale of WORD_LOCALES) {
    const length = wordLength(text[locale] ?? "");
    const limit = limits[locale];
    if (limit !== undefined && length > limit)
      long.push({ locale, problem: "too_long", limit, length });
  }
  return [...long, ...rules];
}

/** The problems that stop a draft being sent (an empty Arabic or Russian does not). */
export const blockingOf = (checks: readonly SiteWordCheck[]): SiteWordCheck[] =>
  checks.filter(blockingWordProblem);

/** The languages with no words yet, among those the phrase needs (plural forms differ per language). */
export const missingOf = (key: string, text: PerLocale<string>): WordLocale[] =>
  missingLocales(key, text);

/** Whether a language needs this phrase at all (Arabic has plural forms English lacks). */
export const neededIn = (key: string, locale: WordLocale): boolean => wordNeeds(key, locale);

/** The first blocking problem a language has, if any. */
export const problemIn = (
  checks: readonly SiteWordCheck[],
  locale: WordLocale,
): SiteWordCheck | null => blockingOf(checks).find((c) => c.locale === locale) ?? null;
