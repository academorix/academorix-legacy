/*
 * The languages of the Oversight app (OM-M4). Plain data and pure functions with no imports, so the
 * provider, the start-up direction check and the tests read the same table.
 *
 * - The app offers the languages whose catalogue covers every word the app shows: English, Arabic
 *   and Russian (`src/functions/__tests__/catalogue-keys.test.ts` fails when a key the app uses is missing in one).
 *   The authority's profile narrows the list to the languages it works in; English and Arabic
 *   are always offered (the web app's rule, `apps/oversight/oversight/src/functions/locales.function.ts`).
 * - Direction comes from here, never from `locale === "ar"` in a screen.
 * - A language is shown in its own script, never with a flag.
 */

export const APP_LOCALES = ["en", "ar", "ru"] as const;
export type AppLocale = (typeof APP_LOCALES)[number];

export type Direction = "ltr" | "rtl";
export type Script = "latin" | "arabic" | "cyrillic";

export interface LocaleInfo {
  /** The English name, searched by the language list, never drawn. */
  label: string;
  /** The language's own name, in its own script. */
  nativeLabel: string;
  dir: Direction;
  script: Script;
}

export const LOCALE_INFO: Readonly<Record<AppLocale, LocaleInfo>> = {
  en: { label: "English", nativeLabel: "English", dir: "ltr", script: "latin" },
  ar: { label: "Arabic", nativeLabel: "العربية", dir: "rtl", script: "arabic" },
  ru: { label: "Russian", nativeLabel: "Русский", dir: "ltr", script: "cyrillic" },
};

export const DEFAULT_LOCALE: AppLocale = "en";

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && (APP_LOCALES as readonly string[]).includes(value);
}

export function directionOf(locale: AppLocale): Direction {
  return LOCALE_INFO[locale].dir;
}

export function scriptOf(locale: AppLocale): Script {
  return LOCALE_INFO[locale].script;
}

/** The app language a language tag asks for (`ar-AE` → `ar`, `ru_RU` → `ru`), or null. */
export function localeOfTag(tag: string | null | undefined): AppLocale | null {
  if (!tag) return null;
  const language = tag.replace("_", "-").split("-")[0]?.toLowerCase() ?? "";
  return isAppLocale(language) ? language : null;
}

/**
 * The language the app starts in: the one the person picked on this device, else the first of
 * the device's languages the app has, else English.
 */
export function startLocale(
  saved: string | null | undefined,
  device: readonly (string | null | undefined)[],
): AppLocale {
  if (isAppLocale(saved)) return saved;
  for (const tag of device) {
    const locale = localeOfTag(tag);
    if (locale) return locale;
  }
  return DEFAULT_LOCALE;
}

/**
 * The languages offered: English and Arabic always, then any other the authority works in. Before
 * sign-in (no profile) every language of the app is offered.
 */
export function offeredLocales(profileLanguages: readonly string[] | null): AppLocale[] {
  if (!profileLanguages) return [...APP_LOCALES];
  const wanted = new Set(
    profileLanguages.map(localeOfTag).filter((l): l is AppLocale => l !== null),
  );
  return APP_LOCALES.filter((l) => l === "en" || l === "ar" || wanted.has(l));
}

/** A name the authority keeps in its languages, in this one (English when it has none). */
export function pickText(value: { en: string; [language: string]: string }, locale: AppLocale) {
  return value[locale] || value.en;
}
