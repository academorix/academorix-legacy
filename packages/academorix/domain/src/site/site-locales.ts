import { SITE_LOCALES, type SiteLocale } from "./site";

/*
 * The fifteen languages of an academy site (owner, 16 Nov 2026; plan .claude/worktrees/LANGUAGES-15.md
 * and NOTES/sites-revamp/LANGUAGES-15-SITES.md): ONE table that the sites app, the editor, Ops and
 * the services read, so no one keeps a second list. Per language: its names, direction, script,
 * CLDR plural categories, whether it is Beta (not yet read by a native reader), the factor its text
 * limits grow or shrink by, the font group, the `lang` attribute, the Open Graph locale and the Intl
 * tag that writes dates and numbers with Latin digits.
 *
 * A classic (schema 1) site never uses this: it stays en, ar and ru (`CLASSIC_SITE_LOCALES`).
 */

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type SiteScript =
  | "latin"
  | "arabic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "cyrillic"
  | "han";

/** The family of fonts a language is set in (self-hosted; see LANGUAGES-15.md "Type for each script"). */
export type SiteFontGroup =
  | "latin"
  | "arabic"
  | "urdu"
  | "persian"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

export type SitePluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

export interface SiteLocaleInfo {
  code: SiteLocale;
  /** The language's name in English ("Chinese, Simplified"). */
  name: string;
  /** The language in its own script ("简体中文"): what a visitor sees in the switcher, never a flag. */
  nativeName: string;
  dir: "ltr" | "rtl";
  script: SiteScript;
  /** CLDR plural categories of the language, in order. */
  pluralCategories: readonly SitePluralCategory[];
  /**
   * The categories the word catalogue must hold a text for. French, Spanish and Portuguese have
   * `many` in CLDR (for millions); a phrase has no separate text for it and the site reads
   * `other`, so it is not required here.
   */
  pluralRequired: readonly SitePluralCategory[];
  /** Not yet read by a native reader: the editor asks the academy to confirm once. */
  beta: boolean;
  /** Text length against English: a phrase's limit is `limit * limitFactor`, rounded up. */
  limitFactor: number;
  fontGroup: SiteFontGroup;
  /** The `<html lang>` value (BCP 47). */
  htmlLang: string;
  /** `og:locale` when the academy's country is unknown (`language_TERRITORY`). */
  ogLocale: string;
  /** The Intl tag for dates, lists and numbers: Latin digits, Gregorian calendar. */
  intlTag: string;
}

const ONE_OTHER = ["one", "other"] as const;

/** The table. Order is the owner's (the language picker's order). */
export const SITE_LOCALE_INFO: Record<SiteLocale, SiteLocaleInfo> = {
  en: {
    code: "en",
    name: "English",
    nativeName: "English",
    dir: "ltr",
    script: "latin",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: false,
    limitFactor: 1,
    fontGroup: "latin",
    htmlLang: "en",
    ogLocale: "en_AE",
    // English keeps the boards' British order ("Saturday 14 November").
    intlTag: "en-GB",
  },
  ar: {
    code: "ar",
    name: "Arabic",
    nativeName: "العربية",
    dir: "rtl",
    script: "arabic",
    pluralCategories: ["zero", "one", "two", "few", "many", "other"],
    pluralRequired: ["zero", "one", "two", "few", "many", "other"],
    beta: false,
    limitFactor: 1,
    fontGroup: "arabic",
    htmlLang: "ar",
    ogLocale: "ar_AE",
    intlTag: "ar-u-nu-latn",
  },
  hi: {
    code: "hi",
    name: "Hindi",
    nativeName: "हिन्दी",
    dir: "ltr",
    script: "devanagari",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "devanagari",
    htmlLang: "hi",
    ogLocale: "hi_IN",
    intlTag: "hi-u-nu-latn",
  },
  ur: {
    code: "ur",
    name: "Urdu",
    nativeName: "اردو",
    dir: "rtl",
    script: "arabic",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1,
    fontGroup: "urdu",
    htmlLang: "ur",
    ogLocale: "ur_PK",
    intlTag: "ur-u-nu-latn",
  },
  bn: {
    code: "bn",
    name: "Bengali",
    nativeName: "বাংলা",
    dir: "ltr",
    script: "bengali",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "bengali",
    htmlLang: "bn",
    ogLocale: "bn_BD",
    intlTag: "bn-u-nu-latn",
  },
  ml: {
    code: "ml",
    name: "Malayalam",
    nativeName: "മലയാളം",
    dir: "ltr",
    script: "malayalam",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.4,
    fontGroup: "malayalam",
    htmlLang: "ml",
    ogLocale: "ml_IN",
    intlTag: "ml-u-nu-latn",
  },
  fil: {
    code: "fil",
    name: "Filipino",
    nativeName: "Filipino",
    dir: "ltr",
    script: "latin",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "fil",
    ogLocale: "fil_PH",
    intlTag: "fil",
  },
  fa: {
    code: "fa",
    name: "Persian",
    nativeName: "فارسی",
    dir: "rtl",
    script: "arabic",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1,
    fontGroup: "persian",
    htmlLang: "fa",
    ogLocale: "fa_IR",
    // Persian's own default is the solar calendar and Persian digits: both are set aside.
    intlTag: "fa-u-ca-gregory-nu-latn",
  },
  ru: {
    code: "ru",
    name: "Russian",
    nativeName: "Русский",
    dir: "ltr",
    script: "cyrillic",
    pluralCategories: ["one", "few", "many", "other"],
    pluralRequired: ["one", "few", "many", "other"],
    beta: false,
    limitFactor: 1.25,
    fontGroup: "cyrillic",
    htmlLang: "ru",
    ogLocale: "ru_RU",
    intlTag: "ru",
  },
  "zh-Hans": {
    code: "zh-Hans",
    name: "Chinese, Simplified",
    nativeName: "简体中文",
    dir: "ltr",
    script: "han",
    pluralCategories: ["other"],
    pluralRequired: ["other"],
    beta: true,
    limitFactor: 0.5,
    fontGroup: "han",
    htmlLang: "zh-Hans",
    ogLocale: "zh_CN",
    intlTag: "zh-Hans-u-nu-latn",
  },
  fr: {
    code: "fr",
    name: "French",
    nativeName: "Français",
    dir: "ltr",
    script: "latin",
    pluralCategories: ["one", "many", "other"],
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "fr",
    ogLocale: "fr_FR",
    intlTag: "fr",
  },
  es: {
    code: "es",
    name: "Spanish",
    nativeName: "Español",
    dir: "ltr",
    script: "latin",
    pluralCategories: ["one", "many", "other"],
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "es",
    ogLocale: "es_ES",
    intlTag: "es",
  },
  "pt-BR": {
    code: "pt-BR",
    name: "Portuguese",
    nativeName: "Português",
    dir: "ltr",
    script: "latin",
    pluralCategories: ["one", "many", "other"],
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "pt-BR",
    ogLocale: "pt_BR",
    intlTag: "pt-BR",
  },
  de: {
    code: "de",
    name: "German",
    nativeName: "Deutsch",
    dir: "ltr",
    script: "latin",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "de",
    ogLocale: "de_DE",
    intlTag: "de",
  },
  tr: {
    code: "tr",
    name: "Turkish",
    nativeName: "Türkçe",
    dir: "ltr",
    script: "latin",
    pluralCategories: ONE_OTHER,
    pluralRequired: ONE_OTHER,
    beta: true,
    limitFactor: 1.25,
    fontGroup: "latin",
    htmlLang: "tr",
    ogLocale: "tr_TR",
    intlTag: "tr",
  },
};

export const isSiteLocale = (v: unknown): v is SiteLocale =>
  typeof v === "string" && (SITE_LOCALES as readonly string[]).includes(v);

export const siteLocaleInfo = (locale: SiteLocale): SiteLocaleInfo => SITE_LOCALE_INFO[locale];

/** The right-to-left languages: Arabic, Urdu, Persian. */
export const SITE_RTL_LOCALES: readonly SiteLocale[] = SITE_LOCALES.filter(
  (l) => SITE_LOCALE_INFO[l].dir === "rtl",
);
export const siteLocaleDir = (locale: SiteLocale): "ltr" | "rtl" => SITE_LOCALE_INFO[locale].dir;

/** The languages not yet read by a native reader (the editor asks for a confirmation once). */
export const SITE_BETA_LOCALES: readonly SiteLocale[] = SITE_LOCALES.filter(
  (l) => SITE_LOCALE_INFO[l].beta,
);

/** The three languages that shipped before the fifteen: required wherever a text is "complete". */
export const SITE_CORE_LOCALES = ["en", "ar", "ru"] as const satisfies readonly SiteLocale[];

/**
 * A limit in characters for a language: the English limit times the language's factor, rounded up
 * (never below 1). Integer arithmetic on thousandths, so 20 * 1.4 is 28 and not 29.
 */
export function siteLimitFor(limit: number, locale: SiteLocale): number {
  const milli = Math.round(SITE_LOCALE_INFO[locale].limitFactor * 1000);
  return Math.max(1, Math.ceil((limit * milli) / 1000));
}

/**
 * A limit that may grow with the language and never shrinks: the academy's own texts (a page title,
 * a policy paragraph) keep the limit they always had and German or Malayalam get the room they
 * need. A platform phrase uses `siteLimitFor` (Chinese is held to half).
 */
export const siteLimitAtLeast = (limit: number, locale: SiteLocale): number =>
  Math.max(limit, siteLimitFor(limit, locale));

/** A limit for every language of the fifteen. */
export function siteLimitsFor(limit: number): Record<SiteLocale, number> {
  return Object.fromEntries(SITE_LOCALES.map((l) => [l, siteLimitFor(limit, l)])) as Record<
    SiteLocale,
    number
  >;
}

/**
 * `og:locale` in `language_TERRITORY` form: the language's own part with the academy's ISO country
 * (`hi_AE`), else the language's usual one (`hi_IN`).
 */
export function siteOgLocale(locale: SiteLocale, country?: string | null): string {
  const info = SITE_LOCALE_INFO[locale];
  const cc = (country ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return info.ogLocale;
  return `${info.ogLocale.split("_")[0]}_${cc}`;
}

/** Whether a language's catalogue must hold a text for this plural form. */
export const siteLocaleNeedsForm = (locale: SiteLocale, form: SitePluralCategory): boolean =>
  SITE_LOCALE_INFO[locale].pluralRequired.includes(form);
