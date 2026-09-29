import type { MetadataRoute } from "next";

import { LOCALES, localePath } from "@/lib/i18n/locale";
import { getAll, pathOf } from "@/lib/marketing/content";
import { languageAlternates } from "@/lib/marketing/seo";
import { absoluteUrl } from "@/lib/marketing/site";

/**
 * Every indexable content document, once per locale, each entry listing its language
 * alternates (hreflang in the sitemap). Legal documents are listed in English only: their
 * translations are drafts (English prevails) and carry `noindex`.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, sports, solutions, resources, legal] = await Promise.all([
    getAll("page"),
    getAll("sport"),
    getAll("solution"),
    getAll("resource"),
    getAll("legal"),
  ]);
  const docs = [...pages, ...sports, ...solutions, ...resources, ...legal].filter(
    (d) => !d.seo.noIndex,
  );
  const entries = docs.map((d) => ({
    path: pathOf(d),
    changeFrequency: "weekly" as const,
    priority: pathOf(d) === "/" ? 1 : d._type === "page" ? 0.8 : 0.6,
    locales: d._type === "legal" ? LOCALES.filter((l) => l === "en") : LOCALES,
  }));
  const now = new Date();
  return entries.flatMap((e) =>
    e.locales.map((locale) => ({
      url: absoluteUrl(localePath(e.path, locale)),
      lastModified: now,
      changeFrequency: e.changeFrequency,
      priority: locale === "en" ? e.priority : Math.round(e.priority * 0.9 * 10) / 10,
      alternates: { languages: languageAlternates(e.path) },
    })),
  );
}
