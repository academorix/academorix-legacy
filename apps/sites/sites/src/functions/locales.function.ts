import type { SiteLocale } from "@academorix/domain";

import { LOCALE_ALT as ALT, LOCALE_CODES } from "../constants/locale-codes.constant.mjs";

/*
 * The fifteen languages as the public site needs them (owner, 16 Nov 2026; NOTES/sites-revamp/
 * LANGUAGES-15-SITES.md). The platform's one table is `SITE_LOCALE_INFO` in
 * `@academorix/domain` (site-locales.ts); this file is the sites app's view of it, written out
 * with type-only imports so the pure libraries and the tests that load them on their own can read it
 * (scripts/site-locales.test.mjs compares the two tables line by line, so they cannot drift).
 *
 * A classic (schema 1) site never uses more than `CLASSIC_LOCALES`: it does not change.
 */

/** The owner's order: the language picker's, the switcher's and the sitemap's. */
export const LOCALES: readonly SiteLocale[] = LOCALE_CODES as readonly SiteLocale[];

/** `en|ar|hi|…|zh-Hans|pt-BR|…`: the language codes as a regular-expression alternative. */
export const LOCALE_ALT: string = ALT;

/** A leading language segment of a path (`/hi`, `/zh-Hans/programmes`), exact case. */
export const LOCALE_PREFIX: RegExp = new RegExp(`^/(?:${LOCALE_ALT})(?=/|$)`);

/** The three languages a classic site has. */
export const CLASSIC_LOCALES: readonly SiteLocale[] = ["en", "ar", "ru"];

/** The family of fonts a language is set in (domain `SiteFontGroup`). */
export type FontGroup =
  | "latin"
  | "arabic"
  | "urdu"
  | "persian"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

export interface LocaleView {
  /** The language in its own script (the switcher; never a flag). */
  native: string;
  dir: "ltr" | "rtl";
  group: FontGroup;
  /** The Intl tag for dates, lists and numbers: Latin digits (`-u-nu-latn`); English keeps en-GB. */
  intl: string;
  /** The separator between two parts of a line ("Dubai, UAE", "دبي، الإمارات"). */
  comma: string;
  /** "from {a} to {b}" written in the language, for two clock times already formatted. */
  span: string;
}

const view = (
  native: string,
  dir: "ltr" | "rtl",
  group: FontGroup,
  intl: string,
  span: string,
  comma = ", ",
): LocaleView => ({ native, dir, group, intl, comma, span });

export const LOCALE_VIEW: Record<SiteLocale, LocaleView> = {
  en: view("English", "ltr", "latin", "en-GB", "{a} to {b}"),
  ar: view("العربية", "rtl", "arabic", "ar-u-nu-latn", "من {a} إلى {b}", "، "),
  hi: view("हिन्दी", "ltr", "devanagari", "hi-u-nu-latn", "{a} से {b} तक"),
  ur: view("اردو", "rtl", "urdu", "ur-u-nu-latn", "{a} سے {b} تک", "، "),
  bn: view("বাংলা", "ltr", "bengali", "bn-u-nu-latn", "{a} থেকে {b}"),
  ml: view("മലയാളം", "ltr", "malayalam", "ml-u-nu-latn", "{a} മുതൽ {b} വരെ"),
  fil: view("Filipino", "ltr", "latin", "fil", "{a} hanggang {b}"),
  fa: view("فارسی", "rtl", "persian", "fa-u-ca-gregory-nu-latn", "از {a} تا {b}", "، "),
  ru: view("Русский", "ltr", "cyrillic", "ru", "с {a} до {b}"),
  "zh-Hans": view("简体中文", "ltr", "han", "zh-Hans-u-nu-latn", "{a} 至 {b}", "，"),
  fr: view("Français", "ltr", "latin", "fr", "de {a} à {b}"),
  es: view("Español", "ltr", "latin", "es", "de {a} a {b}"),
  "pt-BR": view("Português", "ltr", "latin", "pt-BR", "das {a} às {b}"),
  de: view("Deutsch", "ltr", "latin", "de", "{a} bis {b}"),
  tr: view("Türkçe", "ltr", "latin", "tr", "{a} - {b} arası"),
};

/** True for one of the fifteen codes (exact case: `zh-Hans`, `pt-BR`). */
export const isLocale = (v: unknown): v is SiteLocale =>
  typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/**
 * The exact code (`zh-Hans`, `pt-BR`) a segment names when it is written in another case
 * (`zh-hans`, `PT-BR`, `HI`), else null: the address of a language is its exact code, and any other
 * case of it is answered with a permanent redirect to it (`canonicalLocalePath`, src/functions/edge-request.function.ts).
 */
export const exactLocale = (segment: string): SiteLocale | null => {
  const lower = segment.toLowerCase();
  return LOCALES.find((code) => code !== segment && code.toLowerCase() === lower) ?? null;
};

/** The view of a language; an unknown code reads as English. */
export const viewOf = (locale: SiteLocale | string): LocaleView =>
  LOCALE_VIEW[locale as SiteLocale] ?? LOCALE_VIEW.en;

/**
 * The language the registry names a sport in (`shareSportName`): English, Arabic or Russian; the other
 * twelve read the English name until the registry has theirs.
 */
export const shareLocale = (locale: SiteLocale | string): "en" | "ar" | "ru" =>
  locale === "ar" || locale === "ru" ? locale : "en";

/** The right-to-left languages: Arabic, Urdu, Persian. */
export const isRtl = (locale: SiteLocale | string): boolean => viewOf(locale).dir === "rtl";

/**
 * Languages whose short month and weekday names are not words people read (or have none): the
 * board spells them out in Arabic ("السبت 14 نوفمبر"), and so does every language of those scripts.
 */
export const spellsOut = (locale: SiteLocale | string): boolean =>
  ["arabic", "urdu", "persian", "devanagari", "bengali", "malayalam"].includes(
    viewOf(locale).group,
  );

/**
 * A Latin or numeric run (a phone number, an email address) set inside a right-to-left sentence: wrapped
 * in a first-strong isolate (U+2068 … U+2069) so its own order holds ("+971 4 555 0100", not
 * "0100 555 4 971+") and the punctuation after it stays where the sentence puts it. Left to right
 * languages get it back unchanged.
 */
export const isolate = (value: string, locale: SiteLocale | string): string =>
  isRtl(locale) ? `\u2068${value}\u2069` : value;

/**
 * A text written in Latin letters (an academy, branch, team or programme name) set inside a right-to-left
 * sentence, isolated like a phone number (`isolate`) so it keeps its own order and the sentence's
 * punctuation stays where the sentence puts it. A text with no Latin letter, one already isolated, and
 * every left-to-right language get it back unchanged.
 */
export const isolateLatin = (value: string, locale: SiteLocale | string): string =>
  isRtl(locale) && /[A-Za-z]/.test(value) && !/[\u2066-\u2069]/.test(value)
    ? isolate(value, locale)
    : value;

/** The comma between two parts of a line in the visited language. */
export const commaOf = (locale: SiteLocale | string): string => viewOf(locale).comma;

/** A language written with a script that has its own per-script stylesheet (`script-*`). */
export type ScriptSheet =
  | "script-deva"
  | "script-beng"
  | "script-mlym"
  | "script-arab"
  | "script-hans"
  | "script-latx";

/**
 * The per-script sheet a page in `locale` links after the site's (`public/v3/generated/<name>.css`):
 * the web fonts and type rules of that script, so a page loads only its own. English, Arabic and
 * Russian keep theirs in site.css; the other Latin languages need nothing but the Turkish letters
 * of `script-latx`.
 */
export function scriptSheet(locale: SiteLocale | string): ScriptSheet | null {
  switch (viewOf(locale).group) {
    case "devanagari":
      return "script-deva";
    case "bengali":
      return "script-beng";
    case "malayalam":
      return "script-mlym";
    case "urdu":
    case "persian":
      return "script-arab";
    case "han":
      return "script-hans";
    default:
      return locale === "tr" ? "script-latx" : null;
  }
}

/** Bump with the content of a per-script sheet: they are static files like site.css, kept by their address. */
const SCRIPT_SHEET_VERSION = 1;

/** The address of the per-script sheet a page in `locale` links, or null. */
export const scriptSheetHref = (locale: SiteLocale | string): string | null => {
  const name = scriptSheet(locale);
  return name ? `/v3/generated/${name}.css?v=${SCRIPT_SHEET_VERSION}` : null;
};

/**
 * The font files the first paint of a language uses, fetched while the stylesheet loads
 * (public/v3/fonts, `.woff2`, same-origin so `font-src 'self'` holds).
 */
export function firstPaintFonts(locale: SiteLocale | string): readonly string[] {
  switch (viewOf(locale).group) {
    case "arabic":
      return [
        "tajawal-arabic-400-normal",
        "tajawal-arabic-500-normal",
        "tajawal-arabic-700-normal",
      ];
    case "cyrillic":
      return [
        "roboto-cyrillic-400-normal",
        "roboto-cyrillic-500-normal",
        "roboto-cyrillic-700-normal",
      ];
    case "devanagari":
      return script("noto-sans-devanagari-devanagari");
    case "bengali":
      return script("noto-sans-bengali-bengali");
    case "malayalam":
      return script("noto-sans-malayalam-malayalam");
    case "urdu":
      return script("noto-sans-arabic-arabic");
    case "persian":
      return script("vazirmatn-arabic");
    case "han":
      // Latin letters and digits inside Chinese text are Barlow; the Han characters are the system's.
      return ["barlow-latin-400-normal", "barlow-latin-600-normal"];
    default:
      return [
        "barlow-latin-400-normal",
        "barlow-latin-500-normal",
        "barlow-latin-600-normal",
        "barlow-latin-700-normal",
      ];
  }
}

const script = (family: string): string[] =>
  ["400", "600", "800"].map((w) => `${family}-${w}-normal`);

/** The Open Graph locale in `language_TERRITORY` form when the academy's country is unknown. */
export const OG_LOCALE: Record<SiteLocale, string> = {
  en: "en_AE",
  ar: "ar_AE",
  hi: "hi_IN",
  ur: "ur_PK",
  bn: "bn_BD",
  ml: "ml_IN",
  fil: "fil_PH",
  fa: "fa_IR",
  ru: "ru_RU",
  "zh-Hans": "zh_CN",
  fr: "fr_FR",
  es: "es_ES",
  "pt-BR": "pt_BR",
  de: "de_DE",
  tr: "tr_TR",
};
