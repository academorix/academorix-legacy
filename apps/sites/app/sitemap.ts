import type { MetadataRoute } from "next";

import { sitemapEntries } from "@/lib/seo";
import { currentSite, siteIndexable } from "@/lib/site";

/**
 * Per host: every indexable page, once per language, on the site's primary host, with the
 * publish time as lastmod and every language (plus x-default) as alternates. Only page paths
 * the academy published; never a tokenised or personal URL.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const found = await currentSite();
  if (!found) return [];
  return sitemapEntries({
    site: found.site,
    primaryHost: found.primaryHost,
    publishedAt: found.publishedAt,
    indexable: siteIndexable(),
  });
}
