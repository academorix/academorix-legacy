import type { MetadataRoute } from "next";

import { robotsFile } from "@/lib/seo";
import { currentSite, siteIndexable } from "@/lib/site";

/**
 * Per host. Closed for an unknown host, a site marked "don't index" and every deployment that
 * isn't production; AI crawlers are named and follow the same switch. An open site lists the
 * sitemap of its primary host only.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const found = await currentSite();
  return robotsFile({
    primaryHost: found?.primaryHost ?? null,
    noIndex: !!found?.site.seo.noIndex,
    indexable: siteIndexable(),
  });
}
