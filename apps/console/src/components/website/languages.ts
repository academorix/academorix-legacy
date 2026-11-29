import { SITE_LOCALES, SITE_LOCALE_INFO, type SiteLocale } from "@academorix/domain";

/*
 * The fifteen languages a website can speak (owner, 16 Nov 2026; LANGUAGES-15.md), as the Website
 * editor shows them: each in its own script (never a flag, never translated), its direction, a
 * short mark for the narrow switch and whether a native reader has read the words yet. Beta is the
 * twelve languages added after English, Arabic and Russian: the academy confirms once before it
 * turns one on ("not yet read by a native reader"), and visitors never see a Beta mark.
 *
 * The facts are the domain's one table (`SITE_LOCALE_INFO`, `site-locales.ts`); this file adds only
 * the short mark and the editor's helpers, so no second list exists. Runs under node (the test
 * `scripts/__tests__/website-languages.test.mjs`). A code the table does not know is shown as its code, left
 * to right.
 */

export interface LanguageInfo {
  code: string;
  /** In its own script. */
  native: string;
  /** In English: what search matches, beside the native name and the code. */
  english: string;
  dir: "ltr" | "rtl";
  /** Two or three characters for the narrow switch. */
  mark: string;
  beta: boolean;
}

/** The short mark each language wears in the segmented switch (its own script where it has one). */
const MARK: Record<SiteLocale, string> = {
  en: "EN",
  ar: "ع",
  ru: "RU",
  hi: "हि",
  ur: "اردو",
  bn: "বা",
  ml: "മ",
  fil: "FIL",
  fa: "فا",
  "zh-Hans": "中",
  fr: "FR",
  es: "ES",
  "pt-BR": "PT",
  de: "DE",
  tr: "TR",
};

/** The domain's table (`SITE_LOCALE_INFO`) in the domain's order, plus the switch mark. */
export const LANGUAGES: readonly LanguageInfo[] = SITE_LOCALES.map((code) => {
  const i = SITE_LOCALE_INFO[code];
  return {
    code,
    native: i.nativeName,
    english: i.name,
    dir: i.dir,
    mark: MARK[code],
    beta: i.beta,
  };
});

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

export function languageInfo(code: string): LanguageInfo {
  return (
    BY_CODE.get(code) ?? {
      code,
      native: code,
      english: code,
      dir: "ltr",
      mark: code.toUpperCase(),
      beta: false,
    }
  );
}

/** A language in its own script. */
export const nativeName = (code: string): string => languageInfo(code).native;

/** Arabic, Urdu and Persian read right to left. */
export const dirOf = (code: string): "ltr" | "rtl" => languageInfo(code).dir;

export const isBetaLanguage = (code: string): boolean => languageInfo(code).beta;

/** Languages in the catalogue's order, whatever order they were turned on in. */
export function inCatalogueOrder<T extends string>(codes: readonly T[]): T[] {
  const rank = (c: string) => {
    const i = LANGUAGES.findIndex((l) => l.code === c);
    return i < 0 ? LANGUAGES.length : i;
  };
  return [...codes].sort((a, b) => rank(a) - rank(b));
}

/**
 * Does turning on `code` need the one honest confirmation? Only the first time an academy uses a
 * Beta language: `confirmed` is the draft's `betaConfirmed`, and once any Beta language is in it
 * the academy has already said it knows (the same question is not asked for the next one).
 */
export function needsBetaConfirm(confirmed: readonly string[], code: string): boolean {
  return isBetaLanguage(code) && !confirmed.some(isBetaLanguage);
}

/** The languages a search matches: native name, English name or code, case and accent blind. */
export function filterLanguageCodes(codes: readonly string[], query: string): string[] {
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = fold(query.trim());
  if (!q) return [...codes];
  return codes.filter((c) => {
    const i = languageInfo(c);
    return fold(`${i.code} ${i.english} ${i.native}`).includes(q);
  });
}

/** Where a segmented control stops and a menu starts. */
export const SEGMENT_MAX_LANGUAGES = 4;

/**
 * The languages a policy is checked in before it publishes: the ones the server says a publish
 * needs (`required`: the site's default plus English, Arabic and Russian it uses) and any other
 * language the academy has started writing. A language with no words is not checked: visitors
 * reading it see the default language's policy.
 */
export function policyLanguagesToCheck(
  content: {
    title: Record<string, string | undefined>;
    sections: readonly {
      heading: Record<string, string | undefined>;
      paragraphs: Record<string, readonly string[] | undefined>;
    }[];
  },
  locales: readonly SiteLocale[],
  required: readonly SiteLocale[],
): SiteLocale[] {
  const started = (l: SiteLocale) =>
    !!content.title[l]?.trim() ||
    content.sections.some(
      (s) => !!s.heading[l]?.trim() || (s.paragraphs[l] ?? []).some((p) => p.trim()),
    );
  return locales.filter((l) => required.includes(l) || started(l));
}
