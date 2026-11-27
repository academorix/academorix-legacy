/*
 * Plural categories for engines without `Intl.PluralRules`. Hermes (the React Native engine the
 * app ships) implements Intl.Collator, DateTimeFormat and NumberFormat but not PluralRules, and
 * intl-messageformat refuses every `{n, plural, …}` there (MISSING_INTL_API). The translator then
 * fell back to `{name}` substitution and the app showed the raw pattern
 * ("{count, plural, one {# unread} other {# unread}}").
 *
 * `ensurePluralRules()` installs a small `Intl.PluralRules` with the CLDR cardinal rules of the
 * product's fifteen languages (LANGUAGES-15.md) when the engine has none; English rules for any other
 * language. A real implementation is never replaced. Ordinals: English only (no catalog uses
 * `selectordinal` today); every other language answers `other`.
 */

export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";
export type PluralType = "cardinal" | "ordinal";

const languageOf = (locale: string | readonly string[] | undefined): string =>
  ((Array.isArray(locale) ? locale[0] : locale) ?? "en").split(/[-_]/)[0]!.toLowerCase();

/** The CLDR plural category of `n` in `locale`'s language. */
export function pluralCategory(
  locale: string | readonly string[] | undefined,
  n: number,
  type: PluralType = "cardinal",
): PluralCategory {
  const lang = languageOf(locale);
  const abs = Math.abs(n);
  const int = Number.isInteger(abs);
  if (type === "ordinal") {
    if (lang !== "en" || !int) return "other";
    const m10 = abs % 10;
    const m100 = abs % 100;
    if (m10 === 1 && m100 !== 11) return "one";
    if (m10 === 2 && m100 !== 12) return "two";
    if (m10 === 3 && m100 !== 13) return "few";
    return "other";
  }
  if (lang === "ar") {
    if (abs === 0) return "zero";
    if (abs === 1) return "one";
    if (abs === 2) return "two";
    if (!int) return "other";
    const m100 = abs % 100;
    if (m100 >= 3 && m100 <= 10) return "few";
    if (m100 >= 11 && m100 <= 99) return "many";
    return "other";
  }
  if (lang === "ru") {
    if (!int) return "other";
    const m10 = abs % 10;
    const m100 = abs % 100;
    if (m10 === 1 && m100 !== 11) return "one";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
    return "many";
  }
  // Chinese has no plural forms.
  if (lang === "zh") return "other";
  const whole = Math.floor(abs);
  const million = int && abs !== 0 && abs % 1_000_000 === 0;
  // Hindi, Bengali and Persian: zero and one are singular ("0 items" reads like "1 item").
  if (lang === "hi" || lang === "bn" || lang === "fa")
    return whole === 0 || abs === 1 ? "one" : "other";
  // French and Portuguese: 0 and 1 are singular; whole millions take `many` ("1 million de ...").
  if (lang === "fr" || lang === "pt") return whole <= 1 ? "one" : million ? "many" : "other";
  if (lang === "es") return abs === 1 ? "one" : million ? "many" : "other";
  // Filipino: one for 1 to 3, and for any number whose last digit (of the fraction, if it has one) is not 4, 6 or 9.
  if (lang === "fil") {
    const last = Number(String(abs).split(".")[1]?.slice(-1) ?? whole % 10);
    return (int && whole >= 1 && whole <= 3) || ![4, 6, 9].includes(last) ? "one" : "other";
  }
  return abs === 1 && int ? "one" : "other";
}

const CATEGORIES: Record<string, Record<PluralType, readonly PluralCategory[]>> = {
  ar: { cardinal: ["zero", "one", "two", "few", "many", "other"], ordinal: ["other"] },
  ru: { cardinal: ["one", "few", "many", "other"], ordinal: ["other"] },
  en: { cardinal: ["one", "other"], ordinal: ["one", "two", "few", "other"] },
  zh: { cardinal: ["other"], ordinal: ["other"] },
  fr: { cardinal: ["one", "many", "other"], ordinal: ["other"] },
  es: { cardinal: ["one", "many", "other"], ordinal: ["other"] },
  pt: { cardinal: ["one", "many", "other"], ordinal: ["other"] },
};

/** The subset of `Intl.PluralRules` intl-messageformat (and the app) use. */
export class FallbackPluralRules {
  private readonly locale: string;
  private readonly type: PluralType;

  constructor(locales?: string | readonly string[], options?: { type?: PluralType }) {
    this.locale = (Array.isArray(locales) ? locales[0] : (locales as string | undefined)) ?? "en";
    this.type = options?.type ?? "cardinal";
  }

  select(n: number): PluralCategory {
    return pluralCategory(this.locale, Number(n), this.type);
  }

  resolvedOptions() {
    const lang = languageOf(this.locale);
    return {
      locale: this.locale,
      type: this.type,
      pluralCategories: [...(CATEGORIES[lang] ?? CATEGORIES.en!)[this.type]],
    };
  }

  static supportedLocalesOf(locales?: string | readonly string[]): string[] {
    return locales === undefined ? [] : Array.isArray(locales) ? [...locales] : [locales as string];
  }
}

/**
 * Installs `FallbackPluralRules` as `Intl.PluralRules` when the engine has none (Hermes).
 * Returns whether it installed. Safe to call any number of times.
 */
export function ensurePluralRules(intl: typeof Intl = Intl): boolean {
  if (typeof intl.PluralRules === "function") return false;
  Object.defineProperty(intl, "PluralRules", {
    value: FallbackPluralRules,
    writable: true,
    configurable: true,
  });
  return true;
}
