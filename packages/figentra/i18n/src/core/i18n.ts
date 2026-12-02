import type { LocaleSet, ResolvedLocale } from "./define-locales";
import {
  createFormatters,
  resolveFormatLocale,
  type CalendarSystem,
  type Digits,
  type Formatters,
} from "./format";
import type { Direction } from "./rtl";
import { createTranslator, type Catalog, type Translate } from "./translator";

export interface I18nOptions<L extends string> {
  locales: LocaleSet<L>;
  /** Catalog per catalog code (`ResolvedLocale.catalog`). The default locale's is the fallback. */
  catalogs: Readonly<Record<string, Catalog>>;
  locale: L;
  /** The active scope's region locale ("en-AE") — drives number/date/currency conventions. */
  region?: string | null;
  timeZone?: string | null;
  /** Overrides the locale's default digits (Western unless the person opts in). */
  digits?: Digits;
  calendar?: CalendarSystem;
  /** Gregorian dates in every language (see `FormatContext.gregorianOnly`). */
  gregorianOnly?: boolean;
  /** Tenant label overrides and other per-tenant wording (`tenantLabelOverrides`). */
  overrides?: Catalog;
  onMissing?: (key: string, locale: L) => void;
  /** What `t` returns for a key no catalog holds (default: the key; see `TranslatorOptions`). */
  missingText?: (key: string) => string;
}

export interface I18n<L extends string = string, K extends string = string> {
  locale: L;
  definition: ResolvedLocale<L>;
  dir: Direction;
  /** The BCP 47 tag used for formatting (language + region + digits). */
  formatLocale: string;
  digits: Digits;
  calendar: CalendarSystem;
  t: Translate<K>;
  format: Formatters;
}

/**
 * The platform-neutral i18n instance — what the React providers hold, and what a server
 * component (the landing's `/ar`) builds per request.
 */
export function createI18n<L extends string, K extends string = string>(
  opts: I18nOptions<L>,
): I18n<L, K> {
  const definition = opts.locales.get(opts.locale);
  const digits = opts.digits ?? definition.digits;
  const calendar = opts.calendar ?? "gregory";
  const ctx = {
    // Pseudo-locales format like their base catalog's language.
    locale: definition.pseudo ? definition.catalog : definition.code,
    region: opts.region ?? null,
    timeZone: opts.timeZone ?? null,
    digits,
    calendar,
    gregorianOnly: opts.gregorianOnly,
  };
  const fallbackCode = opts.locales.get(opts.locales.defaultLocale).catalog;
  const formatLocale = resolveFormatLocale(ctx, { calendar: null });
  // The bidi pseudo-locale lays the UI out right-to-left.
  const dir = definition.pseudo === "bidi" ? "rtl" : definition.dir;
  return {
    locale: opts.locale,
    definition,
    dir,
    formatLocale,
    digits,
    calendar,
    format: createFormatters(ctx),
    t: createTranslator<K>({
      locale: formatLocale,
      messages: opts.catalogs[definition.catalog] ?? {},
      fallback: opts.catalogs[fallbackCode],
      // A key the active catalogue lacks shows the default language's text: mark it as such.
      fallbackLocale: definition.catalog === fallbackCode ? null : fallbackCode,
      dir,
      overrides: opts.overrides,
      pseudo: definition.pseudo,
      onMissing: opts.onMissing ? (key) => opts.onMissing?.(key, opts.locale) : undefined,
      missingText: opts.missingText,
    }),
  };
}
