import type { MetadataRoute } from "next";

import { robotsFile } from "@/src/functions/seo.function";
import { currentSite, siteIndexable } from "@/src/functions/site.function";

/**
 * Per host. Closed for an unknown host, a site marked "don't index" and every deployment that
 * isn't production; AI crawlers are named and follow the same switch. An open site lists the
 * sitemap of its primary host only. Outside production (staging's
 * `<slug>-sites-staging.academorix.com`, ACA-2171) the file is `Disallow: /` for everyone without
 * asking the API, so it never depends on the site resolving.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const indexable = siteIndexable();
  const found = indexable ? await currentSite() : null;
  return robotsFile({
    primaryHost: found?.primaryHost ?? null,
    noIndex: !!found?.site.seo.noIndex,
    indexable,
  });
}
