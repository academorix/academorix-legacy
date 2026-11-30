import type { MetadataRoute } from "next";

import { SECTION_SLUGS } from "@/src/functions/guides.function";
import { LANGS, langPath, type Lang } from "@/src/functions/i18n.function";
import { languageAlternates } from "@/src/functions/seo.function";
import { absoluteUrl } from "@/src/functions/site.function";
import { isTranslated, source } from "@/src/functions/source.function";

export const revalidate = false;

/**
 * Every help article once per language it is written in, with the others as hreflang
 * alternates. An English article standing in on /ar or /ru is left out (as on the landing,
 * audit L2): it is a duplicate of the English page. Each section's own page (ACA-2351) is written
 * in every language (its words are the interface's), so it is listed in all three.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const sections = SECTION_SLUGS.flatMap((s) => {
    const languages = languageAlternates(`/${s}`, LANGS);
    return LANGS.map((l) => ({
      url: absoluteUrl(langPath(`/${s}`, l)),
      changeFrequency: "monthly" as const,
      priority: 0.8,
      alternates: { languages },
    }));
  });
  const articles = source.getPages("en").flatMap((en) => {
    const path = en.slugs.length ? `/${en.slugs.join("/")}` : "/";
    const langs = LANGS.filter((l): l is Lang => {
      const p = source.getPage(en.slugs, l);
      return p !== undefined && isTranslated(p, l);
    });
    const languages = languageAlternates(path, langs);
    return langs.map((l) => ({
      url: absoluteUrl(langPath(path, l)),
      changeFrequency: "monthly" as const,
      priority: path === "/" ? 1 : 0.6,
      alternates: { languages },
    }));
  });
  return [...articles, ...sections];
}
