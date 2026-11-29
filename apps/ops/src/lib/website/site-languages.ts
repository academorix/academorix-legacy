import { WEBSITE_LOCALES } from "@academorix/api";
import type {
  WebsiteContentLocale,
  WebsiteLocaleInfo,
  WebsiteLocaleStatus,
  WebsitePageLanguages,
} from "@academorix/api";

/*
 * Ops > Website, the fifteen site languages (pure, no React): the one list (`WEBSITE_LOCALES` of
 * `@academorix/api`, the same ids, order and Beta flags as the landing), which of them the Pages
 * board shows first, their names in their own script, and how a page's per-language status is
 * summed up. PAGE-LEVEL status covers all fifteen; the WORDS an editor writes in Ops (promotion copy,
 * status notes, provider wording) stay English, Arabic and Russian (`WORDING_LOCALES` in `values.ts`).
 */

/** Every site language in the landing's order. */
export const SITE_LANGUAGES: readonly WebsiteLocaleInfo[] = WEBSITE_LOCALES;

export const SITE_LANGUAGE_IDS: readonly WebsiteContentLocale[] = SITE_LANGUAGES.map((l) => l.id);

/** The languages shown first and always visible in a row: English, Arabic and Russian. */
export const PRIMARY_LANGUAGES: readonly WebsiteContentLocale[] = ["en", "ar", "ru"];

/** The other twelve, in the landing's order (behind "More languages"). */
export const MORE_LANGUAGES: readonly WebsiteContentLocale[] = SITE_LANGUAGE_IDS.filter(
  (l) => !PRIMARY_LANGUAGES.includes(l),
);

/** Primary first, then the rest: the order of every language list in Ops. */
export const LANGUAGE_ORDER: readonly WebsiteContentLocale[] = [
  ...PRIMARY_LANGUAGES,
  ...MORE_LANGUAGES,
];

/** A site path that starts with a language prefix (`/hi/pricing`, `/zh-hans`): the prefix is dropped. */
export const LOCALE_PREFIX = new RegExp(`^/(${SITE_LANGUAGE_IDS.join("|")})(?=/|$)`);

/** A native reader has not read this language yet (the site shows a "Beta" chip). */
export const isBetaLanguage = (l: WebsiteContentLocale): boolean =>
  SITE_LANGUAGES.find((x) => x.id === l)?.beta ?? false;

/** A language in its own script (never a flag, never translated): the landing's own labels. */
export const LANGUAGE_NATIVE_NAME: Readonly<Record<WebsiteContentLocale, string>> = {
  en: "English",
  ar: "العربية",
  hi: "हिन्दी",
  ur: "اردو",
  bn: "বাংলা",
  ml: "മലയാളം",
  fil: "Filipino",
  fa: "فارسی",
  ru: "Русский",
  "zh-hans": "简体中文",
  fr: "Français",
  es: "Español",
  "pt-br": "Português (Brasil)",
  de: "Deutsch",
  tr: "Türkçe",
};

const RTL = new Set<WebsiteContentLocale>(["ar", "ur", "fa"]);
export const isRtlLanguage = (l: WebsiteContentLocale): boolean => RTL.has(l);

/** A short code for a chip ("EN", "ZH-HANS" shown as "ZH", "PT-BR" as "PT"). */
export const languageCode = (l: WebsiteContentLocale): string =>
  (l === "zh-hans" ? "zh" : l === "pt-br" ? "pt" : l).toUpperCase();

export interface LanguageTally {
  published: number;
  draft: number;
  missing: number;
}

/** How many of `of` (default: every language) are live, have a draft waiting, or are not written. */
export function tallyLanguages(
  languages: Readonly<Partial<WebsitePageLanguages>>,
  of: readonly WebsiteContentLocale[] = SITE_LANGUAGE_IDS,
): LanguageTally {
  const out: LanguageTally = { published: 0, draft: 0, missing: 0 };
  for (const l of of) out[languages[l] ?? "missing"] += 1;
  return out;
}

/** The languages of a row in `state`, in Ops order. */
export function languagesIn(
  languages: Readonly<Partial<WebsitePageLanguages>>,
  state: WebsiteLocaleStatus,
  of: readonly WebsiteContentLocale[] = LANGUAGE_ORDER,
): WebsiteContentLocale[] {
  return of.filter((l) => (languages[l] ?? "missing") === state);
}

/**
 * The languages to name in one line: the first `max` in Ops order, how many more there are. Used where a
 * page can be missing up to fourteen languages ("Hindi, Urdu, Bengali and 11 more").
 */
export function shortList(
  locales: readonly WebsiteContentLocale[],
  max = 3,
): { shown: WebsiteContentLocale[]; more: number } {
  const ordered = LANGUAGE_ORDER.filter((l) => locales.includes(l));
  return { shown: ordered.slice(0, max), more: Math.max(0, ordered.length - max) };
}

/** A language id from a filter value, or null when it is not one of the fifteen. */
export const asSiteLanguage = (v: unknown): WebsiteContentLocale | null =>
  typeof v === "string" && (SITE_LANGUAGE_IDS as readonly string[]).includes(v)
    ? (v as WebsiteContentLocale)
    : null;

/**
 * Per language, how many pages are missing it, for the overview card: the three primary languages
 * first with their own count, then the other twelve summed ("Beta languages: n pages have gaps").
 */
export function missingSummary(
  missingByLocale: Readonly<Partial<Record<WebsiteContentLocale, number>>>,
): {
  primary: { locale: WebsiteContentLocale; count: number }[];
  more: { locale: WebsiteContentLocale; count: number }[];
  /** The most pages missing any one of the other twelve languages. */
  moreMax: number;
  /** How many of the other twelve are missing on at least one page. */
  moreWithGaps: number;
} {
  const at = (l: WebsiteContentLocale) => ({ locale: l, count: missingByLocale[l] ?? 0 });
  const more = MORE_LANGUAGES.map(at);
  return {
    primary: PRIMARY_LANGUAGES.map(at),
    more,
    moreMax: more.reduce((m, x) => Math.max(m, x.count), 0),
    moreWithGaps: more.filter((x) => x.count > 0).length,
  };
}
