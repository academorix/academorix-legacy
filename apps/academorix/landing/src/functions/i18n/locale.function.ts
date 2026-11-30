/**
 * Landing locales and URL shape. English is served unprefixed (`/pricing`); every other language
 * under its own prefix, the lowercase BCP 47 tag (`/ar/pricing`, `/hi/pricing`, `/zh-hans/pricing`,
 * `/pt-br/pricing`). One dynamic route tree, `app/[locale]/…`.
 *
 * Fifteen languages (owner, 16 Nov 2026). Only `en`, `ar` and `ru` are prerendered
 * (`PRERENDERED_LOCALES`, what `generateStaticParams` lists): their dictionaries are TypeScript
 * (`lib/marketing/content/{ar,ru}`). The other twelve (`ASSET_LOCALES`) render on demand and are
 * cached; their dictionaries are static assets (`public/i18n/<code>.json`, built by
 * `scripts/land-i18n-assemble.mjs`) read lazily at request time, never bundled into the Worker.
 *
 * A `beforeFiles` rewrite in `next.config.mjs` maps unprefixed paths to `/en/…`, and a
 * permanent redirect removes any explicit `/en` prefix, so English URLs stay unprefixed. The
 * language list lives in `next.config.mjs` too (it cannot import TypeScript):
 * `scripts/__tests__/locale-table.test.mjs` keeps the two in step.
 */
export const LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-hans",
  "fr",
  "es",
  "pt-br",
  "de",
  "tr",
] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

/** The languages generated at build time (`generateStaticParams`); the others render on demand. */
export const PRERENDERED_LOCALES = ["en", "ar", "ru"] as const satisfies readonly Locale[];

/**
 * A language with hand-written copy tables (small per-page label tables, photo captions, Open Graph
 * cards): the prerendered three. The other twelve read the English entry of such a table
 * (`copyLocale`); their prose comes from the dictionary (`src/constants/marketing/content/dictionaries.constant.ts`).
 */
export type CopyLocale = (typeof PRERENDERED_LOCALES)[number];

/** The font group a language is set in (`src/styles/land/scripts.css` keys its faces on `html[lang]`). */
export type ScriptGroup =
  | "latin"
  | "arabic-ar"
  | "arabic-ur"
  | "arabic-fa"
  | "cyrillic"
  | "devanagari"
  | "bengali"
  | "malayalam"
  | "han";

export interface LocaleMeta {
  dir: "ltr" | "rtl";
  /** The language's name in its own script (never translated, never a flag). */
  label: string;
  /** Canonical BCP 47 tag for `<html lang>`, `hreflang` and `Intl`. */
  htmlLang: string;
  ogLocale: string;
  script: ScriptGroup;
  /**
   * A native reader has not read this language yet. Never drawn in a language picker (ui.md
   * "Language switcher": a language is never tagged Beta); kept in step with the website service.
   */
  beta: boolean;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: {
    dir: "ltr",
    label: "English",
    htmlLang: "en",
    ogLocale: "en_AE",
    script: "latin",
    beta: false,
  },
  ar: {
    dir: "rtl",
    label: "العربية",
    htmlLang: "ar",
    ogLocale: "ar_AE",
    script: "arabic-ar",
    beta: false,
  },
  hi: {
    dir: "ltr",
    label: "हिन्दी",
    htmlLang: "hi",
    ogLocale: "hi_IN",
    script: "devanagari",
    beta: true,
  },
  ur: {
    dir: "rtl",
    label: "اردو",
    htmlLang: "ur",
    ogLocale: "ur_PK",
    script: "arabic-ur",
    beta: true,
  },
  bn: {
    dir: "ltr",
    label: "বাংলা",
    htmlLang: "bn",
    ogLocale: "bn_BD",
    script: "bengali",
    beta: true,
  },
  ml: {
    dir: "ltr",
    label: "മലയാളം",
    htmlLang: "ml",
    ogLocale: "ml_IN",
    script: "malayalam",
    beta: true,
  },
  fil: {
    dir: "ltr",
    label: "Filipino",
    htmlLang: "fil",
    ogLocale: "fil_PH",
    script: "latin",
    beta: true,
  },
  fa: {
    dir: "rtl",
    label: "فارسی",
    htmlLang: "fa",
    ogLocale: "fa_IR",
    script: "arabic-fa",
    beta: true,
  },
  ru: {
    dir: "ltr",
    label: "Русский",
    htmlLang: "ru",
    ogLocale: "ru_RU",
    script: "cyrillic",
    beta: true,
  },
  "zh-hans": {
    dir: "ltr",
    label: "简体中文",
    htmlLang: "zh-Hans",
    ogLocale: "zh_CN",
    script: "han",
    beta: true,
  },
  fr: {
    dir: "ltr",
    label: "Français",
    htmlLang: "fr",
    ogLocale: "fr_FR",
    script: "latin",
    beta: true,
  },
  es: {
    dir: "ltr",
    label: "Español",
    htmlLang: "es",
    ogLocale: "es_ES",
    script: "latin",
    beta: true,
  },
  "pt-br": {
    dir: "ltr",
    label: "Português (Brasil)",
    htmlLang: "pt-BR",
    ogLocale: "pt_BR",
    script: "latin",
    beta: true,
  },
  de: {
    dir: "ltr",
    label: "Deutsch",
    htmlLang: "de",
    ogLocale: "de_DE",
    script: "latin",
    beta: true,
  },
  tr: {
    dir: "ltr",
    label: "Türkçe",
    htmlLang: "tr",
    ogLocale: "tr_TR",
    script: "latin",
    beta: true,
  },
};

/** Right-to-left languages. */
export const RTL_LOCALES: readonly Locale[] = LOCALES.filter((l) => LOCALE_META[l].dir === "rtl");

/** Languages whose dictionary is a static asset read on demand (not a TypeScript dictionary). */
export const ASSET_LOCALES: readonly Locale[] = LOCALES.filter(
  (l) => !(PRERENDERED_LOCALES as readonly string[]).includes(l),
);

/** True for a language rendered on demand from a static-asset dictionary. */
export function isAssetLocale(locale: Locale): boolean {
  return ASSET_LOCALES.includes(locale);
}

export function isLocale(value: string | undefined): value is Locale {
  return (LOCALES as readonly string[]).includes(value ?? "");
}

export function isCopyLocale(value: string | undefined): value is CopyLocale {
  return (PRERENDERED_LOCALES as readonly string[]).includes(value ?? "");
}

/** The language of a hand-written copy table entry: the page's own when it has one, else English. */
export function copyLocale(value: string | undefined): CopyLocale {
  return isCopyLocale(value) ? value : "en";
}

/** An `Intl` tag for a language, with Latin digits (the site shows digits 0-9 in every language). */
export function intlTag(locale: Locale): string {
  return `${LOCALE_META[locale].htmlLang}-u-nu-latn`;
}

/** The locale a pathname is in (`/ar/...` → `ar`, anything else → `en`). */
export function localeOfPath(pathname: string): Locale {
  const first = pathname.split("/")[1];
  return first && isLocale(first) && first !== DEFAULT_LOCALE ? first : DEFAULT_LOCALE;
}

/**
 * Removes the locale prefix: `/ar/pricing` → `/pricing`, `/ar` → `/`. The default locale's
 * internal `/en/…` form is stripped too: while a page is rendered on the server `usePathname()`
 * answers the rewritten path (`/en/pricing`), and a language link built from it must still read
 * `/ar/pricing`, not `/ar/en/pricing`.
 */
export function stripLocale(pathname: string): string {
  const first = pathname.split("/")[1];
  if (!first || !isLocale(first)) return pathname || "/";
  const rest = pathname.slice(first.length + 1);
  return rest === "" ? "/" : rest;
}

/**
 * A site path in `locale`. Only internal page paths are rewritten: absolute URLs, anchors,
 * `mailto:`/`tel:`, API routes and already-prefixed paths pass through untouched.
 */
export function localePath(href: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE || !href.startsWith("/") || href.startsWith("//")) return href;
  if (href.startsWith("/api/") || href.startsWith(`/${locale}/`) || href === `/${locale}`)
    return href;
  // Static files (images, OG cards, feeds) are shared between locales.
  if (/\.[a-z0-9]{2,5}($|[?#])/i.test(href.split("/").pop() ?? "")) return href;
  if (href === "/") return `/${locale}`;
  if (href.startsWith("/?") || href.startsWith("/#")) return `/${locale}${href.slice(1)}`;
  return `/${locale}${href}`;
}

/** The same page in another locale (for the language switch and hreflang). */
export function switchLocalePath(pathname: string, to: Locale): string {
  return localePath(stripLocale(pathname), to);
}
