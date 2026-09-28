import type { MetadataRoute } from "next";

import { getAll, pathOf } from "@/lib/marketing/content";
import { absoluteUrl } from "@/lib/marketing/site";

/** Every indexable content document, plus the hand-built pages (features, demo). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, sports, solutions, resources, legal] = await Promise.all([
    getAll("page"),
    getAll("sport"),
    getAll("solution"),
    getAll("resource"),
    getAll("legal"),
  ]);
  const docs = [...pages, ...sports, ...solutions, ...resources, ...legal].filter((d) => !d.seo.noIndex);
  const extra = ["/features", "/demo", "/solutions"];
  const now = new Date();
  return [
    ...docs.map((d) => ({
      url: absoluteUrl(pathOf(d)),
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: pathOf(d) === "/" ? 1 : d._type === "page" ? 0.8 : 0.6,
    })),
    ...extra.map((p) => ({ url: absoluteUrl(p), lastModified: now, changeFrequency: "monthly" as const, priority: 0.6 })),
  ];
}
