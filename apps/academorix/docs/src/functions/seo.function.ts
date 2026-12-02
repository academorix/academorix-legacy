import type { Metadata } from "next";

import { COPY } from "../constants/copy.constant";
import { LANG_META, LANGS, langPath, type Lang } from "./i18n.function";
import { absoluteUrl, INDEXABLE } from "./site.function";

/**
 * The language's link-preview card (public/og/help-<lang>.png, drawn by scripts/og-cards.mjs):
 * 1200 x 630, absolute (X, WhatsApp and Slack ignore a relative `og:image`), with its size and alt
 * text so a preview reserves the space. Before it there was no `og:image`, and a pasted help link
 * showed a blank file icon (ACA-2093).
 */
export function shareImage(lang: Lang) {
  return {
    url: absoluteUrl(`/og/help-${lang}.png`),
    width: 1200,
    height: 630,
    alt: `Academorix ${COPY[lang].title}`,
    type: "image/png",
  };
}

/** hreflang alternates for a path in the languages it is written in (x-default = English). */
export function languageAlternates(path: string, langs: readonly Lang[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of langs) out[l] = absoluteUrl(langPath(path, l));
  if (langs.includes("en")) out["x-default"] = absoluteUrl(langPath(path, "en"));
  return out;
}

/**
 * Metadata for a help page. A page that stands in English on /ar or /ru names the English page
 * as canonical and is not indexed (it would be a duplicate); outside production nothing is. A
 * by-invitation product's page is never indexed (`noindex`: the "Beta, by invitation" badge says
 * so, lib/page-facts.ts `pageNoindex`). An article's `updated` day, the day its "Updated" badge
 * shows, is its link preview's modified time (ACA-2691).
 */
export function pageMetadata({
  lang,
  path,
  title,
  description,
  translatedIn,
  noindex = false,
  updated,
}: {
  lang: Lang;
  path: string;
  title?: string;
  description?: string;
  translatedIn: readonly Lang[];
  noindex?: boolean;
  updated?: string;
}): Metadata {
  const copy = COPY[lang];
  const written = translatedIn.includes(lang);
  const canonical = absoluteUrl(langPath(path, written ? lang : "en"));
  const fullTitle = title ? `${title} · ${copy.title}` : `Academorix ${copy.title}`;
  return {
    title: fullTitle,
    description: description ?? copy.description,
    alternates: { canonical, languages: languageAlternates(path, translatedIn) },
    robots:
      INDEXABLE && written && !noindex
        ? { index: true, follow: true }
        : { index: false, follow: true },
    openGraph: {
      type: "article",
      ...(updated ? { modifiedTime: updated } : {}),
      siteName: `Academorix ${copy.title}`,
      title: fullTitle,
      description: description ?? copy.description,
      url: canonical,
      locale: LANG_META[lang].ogLocale,
      alternateLocale: translatedIn.filter((l) => l !== lang).map((l) => LANG_META[l].ogLocale),
      images: [shareImage(lang)],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description: description ?? copy.description,
      images: [{ url: shareImage(lang).url, alt: shareImage(lang).alt }],
    },
  };
}

export const ALL_LANGS = LANGS;
