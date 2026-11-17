// Academorix file contract:
// Purpose: robots, part of this unit.
// Boundary: what robots declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { MetadataRoute } from "next";

import { absoluteUrl, INDEXABLE } from "@/src/modules/site/functions/site.function";

/** Production may be crawled (not the search tool, not the index file); every other origin may not. */
export default function robots(): MetadataRoute.Robots {
  if (!INDEXABLE) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/api/", "/en/search", "/ar/search", "/ru/search"] },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
