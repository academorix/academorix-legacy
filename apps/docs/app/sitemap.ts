import type { MetadataRoute } from "next";

import { helpFolderPaths } from "@/lib/catalog";
import { LANGS, langPath, type Lang } from "@/lib/i18n";
import { pageNoindex } from "@/lib/page-facts";
import { languageAlternates } from "@/lib/seo";
import { absoluteUrl } from "@/lib/site";
import { isTranslated, source } from "@/lib/source";

export const revalidate = false;

/**
 * Every help article once per language it is written in, with the others as hreflang
 * alternates. An English article standing in on /ar or /ru is left out (as on the landing,
 * audit L2): it is a duplicate of the English page. Each product's and section's own page (ACA-2351)
 * is written in every language (its words are the interface's), so it is listed in all three.
 * A by-invitation product's pages are left out ("Beta, by invitation": not in search engines,
 * lib/page-facts.ts `pageNoindex`), and each article's entry carries its `updated` day, the day its
 * "Updated" badge shows (ACA-2691).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const sections = helpFolderPaths()
    .filter((s) => !pageNoindex(null, s.split("/")))
    .flatMap((s) => {
      const languages = languageAlternates(`/${s}`, LANGS);
      return LANGS.map((l) => ({
        url: absoluteUrl(langPath(`/${s}`, l)),
        changeFrequency: "monthly" as const,
        priority: 0.8,
        alternates: { languages },
      }));
    });
  const articles = source
    .getPages("en")
    .filter((en) => !pageNoindex(en.data, en.slugs))
    .flatMap((en) => {
      const path = en.slugs.length ? `/${en.slugs.join("/")}` : "/";
      const pages = LANGS.flatMap((l: Lang) => {
        const p = source.getPage(en.slugs, l);
        return p !== undefined && isTranslated(p, l) ? [{ lang: l, page: p }] : [];
      });
      const languages = languageAlternates(
        path,
        pages.map((p) => p.lang),
      );
      return pages.map(({ lang, page }) => ({
        url: absoluteUrl(langPath(path, lang)),
        lastModified: page.data.updated,
        changeFrequency: "monthly" as const,
        priority: path === "/" ? 1 : 0.6,
        alternates: { languages },
      }));
    });
  return [...articles, ...sections];
}
