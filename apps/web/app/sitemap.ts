import type { MetadataRoute } from "next";

import { LOCALES, localePath } from "@/lib/i18n/locale";
import {
  COLLECTIONS,
  getAll,
  getLibrary,
  getHiddenPaths,
  isHiddenPath,
  libraryPath,
  pathOf,
  type LibraryDoc,
  type PostDoc,
} from "@/lib/marketing/content";
import { languageAlternates } from "@/lib/marketing/seo";
import { absoluteUrl } from "@/lib/marketing/site";

/**
 * Every indexable content document, once per locale, each entry listing its language
 * alternates (hreflang in the sitemap). Legal documents are listed in English only: their
 * translations are drafts (English prevails) and carry `noindex`. While a legal draft awaits
 * counsel it is `seo.noIndex` too, so it stays out until that flag is cleared in the Studio.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, sports, solutions, resources, legal, hidden] = await Promise.all([
    getAll("page"),
    getAll("sport"),
    getAll("solution"),
    getAll("resource"),
    getAll("legal"),
    getHiddenPaths(),
  ]);
  // Pages switched off (Careers while `careersVisible` is false, an empty Case studies hub).
  const docs = [...pages, ...sports, ...solutions, ...resources, ...legal].filter(
    (d) => !d.seo.noIndex && !isHiddenPath(pathOf(d), hidden),
  );
  // Resource-library documents with their own page (the changelog is one timeline page).
  const library: LibraryDoc[] = [];
  for (const def of Object.values(COLLECTIONS)) {
    if (!def.detail) continue;
    const all = (await getLibrary(def.type)) as LibraryDoc[];
    library.push(
      ...all.filter(
        (d) =>
          !d.seo.noIndex &&
          (!def.kind || (d as PostDoc).kind === def.kind) &&
          !d.translationPending,
      ),
    );
  }
  const libraryEntries = [...new Map(library.map((d) => [libraryPath(d), d])).keys()].map(
    (path) => ({
      path,
      changeFrequency: "monthly" as const,
      priority: 0.5,
      locales: LOCALES,
    }),
  );
  const entries = docs.map((d) => ({
    path: pathOf(d),
    changeFrequency: "weekly" as const,
    priority: pathOf(d) === "/" ? 1 : d._type === "page" ? 0.8 : 0.6,
    locales: d._type === "legal" ? LOCALES.filter((l) => l === "en") : LOCALES,
  }));
  const now = new Date();
  return [...entries, ...libraryEntries].flatMap((e) =>
    e.locales.map((locale) => ({
      url: absoluteUrl(localePath(e.path, locale)),
      lastModified: now,
      changeFrequency: e.changeFrequency,
      priority: locale === "en" ? e.priority : Math.round(e.priority * 0.9 * 10) / 10,
      alternates: { languages: languageAlternates(e.path) },
    })),
  );
}
