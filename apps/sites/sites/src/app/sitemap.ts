import type { MetadataRoute } from "next";

import { generatedSitemapEntries } from "@/src/functions/generated-pages.function";
import { getLiveData } from "@/src/functions/live.function";
import { sitemapEntries } from "@/src/functions/seo.function";
import { currentSite, siteIndexable } from "@/src/functions/site.function";

/**
 * Per host: every indexable page, once per language, on the site's primary host, with the
 * publish time as lastmod and every language (plus x-default) as alternates. Only page paths
 * the academy published; never a tokenised or personal URL. A redesigned site adds its generated
 * branch and programme pages (`/branches/<key>`, `/programmes/<key>`): the items its published
 * sections show today, in every language the site publishes. The live data is asked for only when
 * the sitemap is open (production, not "don't index"), and for the primary host (it names the same
 * academy as any of its hosts).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const found = await currentSite();
  if (!found) return [];
  const indexable = siteIndexable();
  const pages = sitemapEntries({
    site: found.site,
    primaryHost: found.primaryHost,
    publishedAt: found.publishedAt,
    indexable,
    enabled: found.v2?.locales ?? null,
  });
  const doc = found.v2;
  if (!doc || !indexable || doc.seo.noIndex) return pages;
  return [
    ...pages,
    ...generatedSitemapEntries({
      doc,
      live: await getLiveData(found.primaryHost),
      primaryHost: found.primaryHost,
      publishedAt: found.publishedAt,
      indexable,
    }),
  ];
}
