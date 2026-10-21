import type { Metadata } from "next";

import { LOCALES, LOCALE_META, localePath, type Locale } from "../i18n/locale";
import { SITE_NAME, absoluteUrl } from "./site";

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
};

/** The one place Open Graph, Twitter, canonical and robots metadata is assembled (backlog 11.3). */
export function defineShareMeta(i: ShareMetaInput): Metadata {
  const url = absoluteUrl(localePath(i.path, i.locale));
  const languages: Record<string, string> = {};
  if (i.alternates) {
    for (const l of LOCALES)
      languages[LOCALE_META[l].htmlLang] = absoluteUrl(localePath(i.path, l));
    languages["x-default"] = absoluteUrl(i.path);
  }
  return {
    description: i.description,
    alternates: { canonical: url, ...(i.alternates ? { languages } : {}) },
    openGraph: {
      title: i.title,
      description: i.description,
      url,
      siteName: SITE_NAME,
      type: i.type ?? "website",
      locale: LOCALE_META[i.locale].ogLocale,
      ...(i.alternates
        ? {
            alternateLocale: LOCALES.filter((l) => l !== i.locale).map(
              (l) => LOCALE_META[l].ogLocale,
            ),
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
