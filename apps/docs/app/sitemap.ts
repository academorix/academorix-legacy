import type { MetadataRoute } from "next";

import { LANGS, langPath, type Lang } from "@/lib/i18n";
import { languageAlternates } from "@/lib/seo";
import { absoluteUrl } from "@/lib/site";
import { isTranslated, source } from "@/lib/source";

export const revalidate = false;

/**
 * Every help article once per language it is written in, with the others as hreflang
 * alternates. An English article standing in on /ar or /ru is left out (as on the landing,
 * audit L2): it is a duplicate of the English page.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages("en").flatMap((en) => {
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
}
