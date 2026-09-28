/**
 * Presentation tool: where each document renders on the landing, so editors can jump between
 * the desk and the live preview. Paths mirror `pathOf()` in `apps/web/lib/marketing/content`.
 */
import {
  defineDocuments,
  defineLocations,
  type PresentationPluginOptions,
} from "sanity/presentation";

const BASE: Record<string, string> = {
  sport: "/sports",
  solution: "/solutions",
  resource: "/resources",
  legal: "/legal",
};

export const resolve: PresentationPluginOptions["resolve"] = {
  mainDocuments: defineDocuments([
    { route: "/", filter: `_type == "page" && path == "/" && coalesce(language, "en") == "en"` },
    {
      route: "/sports/:slug",
      filter: `_type == "sport" && slug.current == $slug && coalesce(language, "en") == "en"`,
    },
    {
      route: "/solutions/:slug",
      filter: `_type == "solution" && slug.current == $slug && coalesce(language, "en") == "en"`,
    },
    {
      route: "/resources/:slug",
      filter: `_type == "resource" && slug.current == $slug && coalesce(language, "en") == "en"`,
    },
    {
      route: "/legal/:slug",
      filter: `_type == "legal" && slug.current == $slug && coalesce(language, "en") == "en"`,
    },
    {
      route: "/:path",
      filter: `_type == "page" && path == "/" + $path && coalesce(language, "en") == "en"`,
    },
  ]),
  locations: {
    page: defineLocations({
      select: { title: "title", path: "path" },
      resolve: (doc) =>
        doc?.path ? { locations: [{ title: doc.title ?? "Page", href: doc.path }] } : null,
    }),
    ...Object.fromEntries(
      Object.entries(BASE).map(([type, base]) => [
        type,
        defineLocations({
          select: { title: "title", slug: "slug.current" },
          resolve: (doc) =>
            doc?.slug
              ? {
                  locations: [
                    { title: doc.title ?? "Untitled", href: `${base}/${doc.slug}` },
                    { title: "Index", href: base },
                  ],
                }
              : null,
        }),
      ]),
    ),
    navigation: defineLocations({
      message: "The navigation renders on every page.",
      tone: "positive",
      locations: [{ title: "Home", href: "/" }],
    }),
    siteSettings: defineLocations({
      message: "Site settings apply to every page.",
      tone: "positive",
      locations: [{ title: "Home", href: "/" }],
    }),
  },
};
