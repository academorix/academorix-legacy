import type { Metadata } from "next";

import { LOCALES, LOCALE_META, localePath, type Locale } from "../i18n/locale.function";
import { SITE_NAME, absoluteUrl } from "./site.function";

export type ShareMetaInput = {
  /** English base path of the page (`/pricing`, `/s/<token>`). */
  path: string;
  locale: Locale;
  title: string;
  description: string;
  /** Explicit image; omit to let a sibling `opengraph-image` file (or the layout default) apply. */
  image?: { url: string; width?: number; height?: number; alt?: string };
  type?: "website" | "article";
  noIndex?: boolean;
  /** Emit hreflang alternates (public pages); off for personal, noindex pages. */
  alternates?: boolean;
  /** The locales the page is indexable in (hreflang lists only these); default: every locale. */
  alternateLocales?: readonly Locale[];
  /** The locale whose URL is the canonical (a page standing in English points at English). */
  canonicalLocale?: Locale;
};

/**
 * `hreflang` alternates for a base (English) path: every locale the page is indexable in
 * (default: all fifteen, by their canonical tags: `zh-Hans`, `pt-BR`) plus `x-default` (English).
 */
export function languageAlternates(
  path: string,
  locales: readonly Locale[] = LOCALES,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of locales) out[LOCALE_META[l].htmlLang] = absoluteUrl(localePath(path, l));
  out["x-default"] = absoluteUrl(path);
  return out;
}

/** The one place Open Graph, Twitter, canonical and robots metadata is assembled (backlog 11.3). */
export function defineShareMeta(i: ShareMetaInput): Metadata {
  const url = absoluteUrl(localePath(i.path, i.locale));
  const canonical = absoluteUrl(localePath(i.path, i.canonicalLocale ?? i.locale));
  const locales = i.alternateLocales ?? LOCALES;
  const languages: Record<string, string> = {};
  if (i.alternates) {
    for (const l of locales)
      languages[LOCALE_META[l].htmlLang] = absoluteUrl(localePath(i.path, l));
    languages["x-default"] = absoluteUrl(i.path);
  }
  return {
    description: i.description,
    alternates: { canonical, ...(i.alternates ? { languages } : {}) },
    openGraph: {
      title: i.title,
      description: i.description,
      url,
      siteName: SITE_NAME,
      type: i.type ?? "website",
      locale: LOCALE_META[i.locale].ogLocale,
      ...(i.alternates
        ? {
            alternateLocale: locales
              .filter((l) => l !== i.locale)
              .map((l) => LOCALE_META[l].ogLocale),
          }
        : {}),
      ...(i.image ? { images: [i.image] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: i.title,
      description: i.description,
      ...(i.image ? { images: [i.image.url] } : {}),
    },
    robots: i.noIndex ? { index: false, follow: false } : undefined,
  };
}
