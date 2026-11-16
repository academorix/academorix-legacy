/**
 * Landing locales and URL shape. English is served unprefixed (`/pricing`), Arabic under
 * `/ar` (`/ar/pricing`), Russian under `/ru`. One dynamic route tree — `app/[locale]/…` —
 * with `generateStaticParams` for `en`, `ar` and `ru` and `dynamicParams = false`.
 *
 * A `beforeFiles` rewrite in `next.config.mjs` maps unprefixed paths to `/en/…`, and a
 * permanent redirect removes any explicit `/en` prefix, so English URLs stay unprefixed.
 */
export const LOCALES = ["en", "ar", "ru"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_META: Record<
  Locale,
  { dir: "ltr" | "rtl"; label: string; htmlLang: string; ogLocale: string }
> = {
  en: { dir: "ltr", label: "English", htmlLang: "en", ogLocale: "en_AE" },
  ar: { dir: "rtl", label: "العربية", htmlLang: "ar", ogLocale: "ar_AE" },
  ru: { dir: "ltr", label: "Русский", htmlLang: "ru", ogLocale: "ru_RU" },
};

export function isLocale(value: string | undefined): value is Locale {
  return (LOCALES as readonly string[]).includes(value ?? "");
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
