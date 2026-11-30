/**
 * Presentation tool: where each document renders on the landing, so editors can jump between
 * the desk and the live preview. Paths mirror `pathOf()` in `apps/academorix/landing/src/constants/marketing/content`.
 */
import {
  defineDocuments,
  defineLocations,
  type PresentationPluginOptions,
} from "sanity/presentation";

interface LibraryPreview {
  kind?: string;
}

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
    ...Object.fromEntries(
      (
        [
          ["post", (d: LibraryPreview) => (d.kind === "guide" ? "guides" : "blog")],
          ["caseStudy", () => "case-studies"],
          ["template", () => "templates"],
          ["webinar", () => "webinars"],
          ["helpArticle", () => "help"],
        ] as const
      ).map(([type, hub]) => [
        type,
        defineLocations({
          select: { title: "title", slug: "slug.current", kind: "kind" },
          resolve: (doc) =>
            doc?.slug
              ? {
                  locations: [
                    {
                      title: doc.title ?? "Untitled",
                      href: `/resources/${hub(doc as LibraryPreview)}/${doc.slug}`,
                    },
                    { title: "Hub", href: `/resources/${hub(doc as LibraryPreview)}` },
                  ],
                }
              : null,
        }),
      ]),
    ),
    changelogEntry: defineLocations({
      select: { title: "title", slug: "slug.current" },
      resolve: (doc) =>
        doc?.slug
          ? {
              locations: [
                { title: doc.title ?? "Entry", href: `/resources/changelog#${doc.slug}` },
              ],
            }
          : null,
    }),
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
