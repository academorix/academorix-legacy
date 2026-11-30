import type { MetadataRoute } from "next";

import { robotsFile } from "@/src/functions/marketing/ai-crawlers.function";
import { INDEXABLE, absoluteUrl } from "@/src/functions/marketing/site.function";

/** Production allows search and the named AI crawlers; every other origin disallows all. */
export default function robots(): MetadataRoute.Robots {
  return robotsFile({ indexable: INDEXABLE, sitemap: absoluteUrl("/sitemap.xml") });
}
