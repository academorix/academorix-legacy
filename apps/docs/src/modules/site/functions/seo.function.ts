// Academorix file contract:
// Purpose: Metadata and canonical-link helpers for the help centre pages.
// Boundary: what seo.function declares and nothing the rest of the site module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { Metadata } from "next";

import { COPY } from "./copy.function";
import { LANG_META, LANGS, langPath, type Lang } from "./i18n.function";
import { absoluteUrl, INDEXABLE } from "../../../../lib/site";

/** hreflang alternates for a path in the languages it is written in (x-default = English). */
export function languageAlternates(path: string, langs: readonly Lang[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of langs) out[l] = absoluteUrl(langPath(path, l));
  if (langs.includes("en")) out["x-default"] = absoluteUrl(langPath(path, "en"));
  return out;
}

/**
 * Metadata for a help page. A page that stands in English on /ar or /ru names the English page
 * as canonical and is not indexed (it would be a duplicate); outside production nothing is.
 */
export function pageMetadata({
  lang,
  path,
  title,
  description,
  translatedIn,
}: {
  lang: Lang;
  path: string;
  title?: string;
  description?: string;
  translatedIn: readonly Lang[];
}): Metadata {
  const copy = COPY[lang];
  const written = translatedIn.includes(lang);
  const canonical = absoluteUrl(langPath(path, written ? lang : "en"));
  const fullTitle = title ? `${title} · ${copy.title}` : `Academorix ${copy.title}`;
  return {
    title: fullTitle,
    description: description ?? copy.description,
    alternates: { canonical, languages: languageAlternates(path, translatedIn) },
    robots: INDEXABLE && written ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      type: "article",
      siteName: `Academorix ${copy.title}`,
      title: fullTitle,
      description: description ?? copy.description,
      url: canonical,
      locale: LANG_META[lang].ogLocale,
      alternateLocale: translatedIn.filter((l) => l !== lang).map((l) => LANG_META[l].ogLocale),
    },
    twitter: { card: "summary", title: fullTitle, description: description ?? copy.description },
  };
}

export const ALL_LANGS = LANGS;
