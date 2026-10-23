import type { MetadataRoute } from "next";

import { currentSite, requestHost } from "@/lib/site";

/** Per host: an unknown host or a site marked "don't index" asks every crawler to stay out. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const [host, found] = await Promise.all([requestHost(), currentSite()]);
  if (!host || !found || found.site.seo.noIndex)
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: "/" }],
    sitemap: `https://${host}/sitemap.xml`,
  };
}
