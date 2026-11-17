/*
 * The one registry of Oversight's languages (owner, 15 Nov 2026: the same fifteen as the landing
 * page and the console; `.claude/worktrees/LANGUAGES-15.md`). Plain data and pure functions with no
 * imports, so the app, the before-paint script check and the tests all read the same table.
 *
 * - A language is shown in its own script, never with a flag.
 * - Every language but English and Arabic is Beta until a native reader has read it.
 * - Direction comes from here, never from `locale === "ar"` in a screen.
 * - A language is OFFERED in a picker when the authority's profile lists it AND its catalogue
 *   covers at least 90% of the English one (`offeredLocales`); English and Arabic always.
 */

export const APP_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

/** QA pseudo-locales of the shared package: English made long and accented / laid out right to left. */
export const QA_LOCALES = ["en-XA", "ar-XB"] as const;
export type QaLocale = (typeof QA_LOCALES)[number];

/** What a person (or the dev flag) can pick: a language, or a QA pseudo-locale. */
export type PickerLocale = AppLocale | QaLocale;

export type Direction = "ltr" | "rtl";
export type Script =
  | "latin"
  | "arabic"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

/**
 * The type family of a language (LANGUAGES-15.md "Type for each script"). `styles-languages.css`
 * sets the faces for each key through `:lang()`.
 */
export type FontKey =
  | "latin"
  | "arabic"
  | "arabic-ur"
  | "arabic-fa"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

export interface LocaleInfo {
  code: AppLocale;
  /** English name, for screen readers and the admin's own rows. */
  label: string;
  /** The language's own name, in its own script. */
  nativeLabel: string;
  dir: Direction;
  script: Script;
  /** Translated, being read by native speakers. */
  beta: boolean;
  font: FontKey;
  /** The language writes lower case inside a sentence (German nouns keep their capital). */
  lowerInSentence: boolean;
  /** CLDR cardinal plural categories (LANGUAGES-15.md). */
  plurals: readonly ("zero" | "one" | "two" | "few" | "many" | "other")[];
}

const info = (
  code: AppLocale,
  label: string,
  nativeLabel: string,
  script: Script,
  font: FontKey,
  plurals: LocaleInfo["plurals"],
  options: { dir?: Direction; lower?: boolean } = {},
): LocaleInfo => ({
  code,
  label,
  nativeLabel,
  dir: options.dir ?? "ltr",
  script,
  beta: code !== "en" && code !== "ar",
  font,
  lowerInSentence: options.lower ?? false,
  plurals,
});

const ONE_OTHER = ["one", "other"] as const;
const ONE_MANY_OTHER = ["one", "many", "other"] as const;

export const LOCALE_INFO: Readonly<Record<AppLocale, LocaleInfo>> = {
  en: info("en", "English", "English", "latin", "latin", ONE_OTHER, { lower: true }),
  ar: info(
    "ar",
    "Arabic",
    "العربية",
    "arabic",
    "arabic",
    ["zero", "one", "two", "few", "many", "other"],
    {
      dir: "rtl",
    },
  ),
  hi: info("hi", "Hindi", "हिन्दी", "devanagari", "devanagari", ONE_OTHER),
  ur: info("ur", "Urdu", "اردو", "arabic", "arabic-ur", ONE_OTHER, { dir: "rtl" }),
  bn: info("bn", "Bengali", "বাংলা", "bengali", "bengali", ONE_OTHER),
  ml: info("ml", "Malayalam", "മലയാളം", "malayalam", "malayalam", ONE_OTHER),
  fil: info("fil", "Filipino", "Filipino", "latin", "latin", ONE_OTHER, { lower: true }),
  fa: info("fa", "Persian", "فارسی", "arabic", "arabic-fa", ONE_OTHER, { dir: "rtl" }),
  ru: info("ru", "Russian", "Русский", "cyrillic", "cyrillic", ["one", "few", "many", "other"], {
    lower: true,
  }),
  "zh-Hans": info("zh-Hans", "Chinese, Simplified", "简体中文", "han", "han", ["other"]),
  fr: info("fr", "French", "Français", "latin", "latin", ONE_MANY_OTHER, { lower: true }),
  es: info("es", "Spanish", "Español", "latin", "latin", ONE_MANY_OTHER, { lower: true }),
  "pt-BR": info("pt-BR", "Portuguese", "Português", "latin", "latin", ONE_MANY_OTHER, {
    lower: true,
  }),
  de: info("de", "German", "Deutsch", "latin", "latin", ONE_OTHER),
  tr: info("tr", "Turkish", "Türkçe", "latin", "latin", ONE_OTHER, { lower: true }),
};

/** The QA pseudo-locales: never in a production picker (the dev flag lists them). */
export const QA_INFO: Readonly<
  Record<QaLocale, { label: string; nativeLabel: string; dir: Direction; catalog: AppLocale }>
> = {
  "en-XA": { label: "Pseudo (accented)", nativeLabel: "[Þšéûðö]", dir: "ltr", catalog: "en" },
  "ar-XB": { label: "Pseudo (RTL)", nativeLabel: "Pseudo RTL", dir: "rtl", catalog: "en" },
};

/** The languages written right to left. The before-paint script (`public/boot.js`) repeats this list. */
export const RTL_LOCALES: readonly PickerLocale[] = [
  ...APP_LOCALES.filter((c) => LOCALE_INFO[c].dir === "rtl"),
  "ar-XB",
];

/** A catalogue that covers less of English than this is not offered in a picker. */
export const OFFER_THRESHOLD = 90;

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (APP_LOCALES as readonly string[]).includes(value);
}

export function isPickerLocale(value: unknown): value is PickerLocale {
  return isAppLocale(value) || (QA_LOCALES as readonly string[]).includes(value as string);
}

export function isQaLocale(value: unknown): value is QaLocale {
  return (QA_LOCALES as readonly string[]).includes(value as string);
}

/** The language a pick reads its words in (a pseudo-locale reads English). */
export function catalogOf(locale: PickerLocale): AppLocale {
  return isQaLocale(locale) ? QA_INFO[locale].catalog : locale;
}

export function directionOf(locale: PickerLocale): Direction {
  return isQaLocale(locale) ? QA_INFO[locale].dir : LOCALE_INFO[locale].dir;
}

export function nativeLabelOf(locale: PickerLocale): string {
  return isQaLocale(locale) ? QA_INFO[locale].nativeLabel : LOCALE_INFO[locale].nativeLabel;
}

export function labelOf(locale: PickerLocale): string {
  return isQaLocale(locale) ? QA_INFO[locale].label : LOCALE_INFO[locale].label;
}

/** The `lang` of the page for a pick (a pseudo-locale is English text). */
export function documentLang(locale: PickerLocale): string {
  return catalogOf(locale);
}

/** What `coverage` of the generated manifest (`locales/oversight-coverage.json`) carries per language. */
export type CoverageManifest = {
  readonly locales: Readonly<Record<string, { readonly percent: number }>>;
};

/**
 * The languages a picker offers, in the registry's order: the authority's own list (`undefined`
 * before the profile is known), narrowed to the catalogues that are at least `OFFER_THRESHOLD` of
 * English (English and Arabic always), or all fifteen with the dev flag, which also lists the QA
 * pseudo-locales.
 */
export function offeredLocales(options: {
  profileLanguages?: readonly string[] | null;
  coverage: CoverageManifest;
  all?: boolean;
}): readonly PickerLocale[] {
  const { profileLanguages, coverage, all } = options;
  const listed = APP_LOCALES.filter((c) => !profileLanguages || profileLanguages.includes(c));
  const covered = listed.filter(
    (c) =>
      all || c === "en" || c === "ar" || (coverage.locales[c]?.percent ?? 0) >= OFFER_THRESHOLD,
  );
  return all ? [...covered, ...QA_LOCALES] : covered;
}

/** A name the authority keeps in its languages (`LocalizedText` of the contract). */
type NamedText = { en: string; [language: string]: string | undefined };

/**
 * The value of a name in a language: that language's own, else for Urdu and Persian the Arabic one
 * (the same script and, for a name, usually the same spelling), else English. Authority, academy,
 * office and place names stay as written; none is ever translated by the app.
 */
export function pickText(value: NamedText, locale: PickerLocale): string {
  const language = catalogOf(locale);
  const own = value[language];
  if (own) return own;
  if (language === "ur" || language === "fa") return value.ar || value.en;
  return value.en;
}

/** Lower-cases a catalogue word put inside a sentence, where the language writes lower case. */
export function lowerInSentence(word: string, locale: PickerLocale): string {
  const language = catalogOf(locale);
  return LOCALE_INFO[language].lowerInSentence ? word.toLocaleLowerCase(language) : word;
}

/**
 * A BCP 47 tag for React Aria's own words, numbers and calendars: Latin digits and the Gregorian
 * calendar always (Persian would otherwise get the Solar Hijri one), the profile's region only when
 * the profile gives one. A pseudo-locale that lays out right to left says `ar`
 * so React Aria mirrors its widgets too.
 */
export function ariaTag(locale: PickerLocale, region?: string | null): string {
  const base = locale === "ar-XB" ? "ar" : catalogOf(locale);
  const [language, ...rest] = base.split("-");
  // "pt-BR" with an authority region becomes "pt-AE": one region only.
  const tag = region ? [language, ...rest.filter((p) => p.length === 4), region].join("-") : base;
  return `${tag}-u-ca-gregory-nu-latn`;
}

/** A language's catalogue laid over English: a key it lacks shows English, never a raw key. */
export function catalogueOverEnglish(
  en: Readonly<Record<string, string>>,
  own: Readonly<Record<string, string>>,
): Record<string, string> {
  const merged: Record<string, string> = { ...en };
  for (const [key, message] of Object.entries(own))
    if (key in en && typeof message === "string" && message.trim() !== "") merged[key] = message;
  return merged;
}
