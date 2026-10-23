import { SITE_LOCALES } from "@academorix/domain";
import type { MetadataRoute } from "next";

import { currentSite, requestHost } from "@/lib/site";
import { localizeHref } from "@/lib/site-url";

/** Per host: every indexable page, with its other languages as alternates. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [host, found] = await Promise.all([requestHost(), currentSite()]);
  if (!host || !found || found.site.seo.noIndex) return [];
  const d = found.site.defaultLocale;
  const abs = (path: string) => `https://${host}${path === "/" ? "" : path}`;
  return found.site.pages
    .filter((p) => !p.seo?.noIndex)
    .map((p) => ({
      url: abs(p.path),
      alternates: {
        languages: Object.fromEntries(
          SITE_LOCALES.filter((l) => l !== d && !!p.title[l]?.trim()).map((l) => [
            l,
            abs(localizeHref(p.path, l, d)),
          ]),
        ),
      },
    }));
}
