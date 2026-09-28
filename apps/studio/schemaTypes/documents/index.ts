/**
 * Document types — mirrors `DocTypeMap`, `NavigationDoc` and `SiteSettingsDoc` in
 * `apps/web/lib/marketing/content/schema/index.ts`.
 *
 * Every document carries a hidden `language` field (EN/AR, document-level localisation via
 * `@sanity/document-internationalization`). Slugs are unique per type *and* language, so the
 * Arabic translation of `/pricing` keeps the slug `pricing`.
 */
import CogIcon from "@sanity/icons/Cog";
import DocumentIcon from "@sanity/icons/Document";
import DocumentTextIcon from "@sanity/icons/DocumentText";
import MenuIcon from "@sanity/icons/Menu";
import RocketIcon from "@sanity/icons/Rocket";
import StarIcon from "@sanity/icons/Star";
import UsersIcon from "@sanity/icons/Users";
import type { ComponentType } from "react";
import {
  defineArrayMember,
  defineField,
  defineType,
  type FieldDefinition,
  type SlugValidationContext,
} from "sanity";

import { apiVersion } from "../../env";
import { SECTION_TYPES } from "../sections";
import {
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../helpers";
import { NAV_GROUP_LAYOUTS, RESOURCE_STATUSES, SOLUTION_KINDS, SPORT_STATUSES } from "../lists";

/** Document types rendered through the page builder (and translated per document). */
export const PAGE_BUILDER_TYPES = ["page", "sport", "solution", "resource", "legal"] as const;
/** Singletons: one fixed-id document per language (`navigation-en`, `siteSettings-ar`…). */
export const SINGLETON_TYPES = ["navigation", "siteSettings"] as const;

const GROUPS = [
  { name: "content", title: "Content", default: true },
  { name: "sections", title: "Sections" },
  { name: "seo", title: "SEO" },
];

export const languageField = defineField({
  name: "language",
  type: "string",
  readOnly: true,
  hidden: true,
});

async function isUniquePerLanguage(slug: string, ctx: SlugValidationContext): Promise<boolean> {
  const { document, getClient } = ctx;
  if (!document) return true;
  const id = document._id.replace(/^drafts\./, "");
  return getClient({ apiVersion }).fetch<boolean>(
    `!defined(*[_type == $type && slug.current == $slug && coalesce(language, "en") == $language
      && !(_id in [$id, "drafts." + $id])][0]._id)`,
    { type: document._type, slug, language: (document.language as string | undefined) ?? "en", id },
  );
}

/** Group the ~65 section types in the "Add item" menu. */
const SECTION_GROUPS: { name: string; title: string; of: string[] }[] = [
  {
    name: "basics",
    title: "Page basics",
    of: [
      "hero",
      "anchorNav",
      "demoBooking",
      "facts",
      "featureGrid",
      "audienceGrid",
      "faq",
      "cta",
      "prose",
      "linkGrid",
      "comingSoon",
      "table",
      "stats",
      "comparison",
      "testimonials",
      "pricingTeaser",
      "appShowcase",
    ],
  },
  {
    name: "home",
    title: "Home & product",
    of: [
      "personaHero",
      "dayTimeline",
      "sportSwitcher",
      "sportGrid",
      "academyCharts",
      "roiCalculator",
      "rtlDemo",
    ],
  },
  {
    name: "sports",
    title: "Sports",
    of: [
      "cardGallery",
      "sportHero",
      "sportRoles",
      "sportTerminology",
      "sportAttributes",
      "playerCard",
    ],
  },
  {
    name: "safety",
    title: "Safety & trust",
    of: [
      "safetyTracker",
      "safePickup",
      "accessLog",
      "photoConsent",
      "verifiedCoaches",
      "ratioGuard",
      "medicalCard",
      "concernButton",
      "messagingRules",
      "emergencyBroadcast",
      "autonomyLadder",
      "dataProtection",
      "safetyHighlight",
      "trustPractices",
      "dataResidency",
      "subProcessors",
      "certRoadmap",
      "dpaRequest",
      "disclosure",
    ],
  },
  {
    name: "ai",
    title: "AI (coming soon)",
    of: ["aiEngine", "assistantShowcase", "aiPrinciples", "aiWaitlist", "aiTeaser"],
  },
  {
    name: "solutions",
    title: "Solutions",
    of: [
      "solutionHero",
      "painOutcome",
      "jobs",
      "solutionSteps",
      "procurement",
      "solutionIntegrations",
    ],
  },
  {
    name: "pricing",
    title: "Pricing",
    of: [
      "pricingPlans",
      "pricingEstimator",
      "pricingComparison",
      "pricingAddOns",
      "pricingEnterprise",
    ],
  },
];

const sectionsField = defineField({
  name: "sections",
  type: "array",
  group: "sections",
  description: "The page builder: rendered top to bottom.",
  of: SECTION_TYPES.map((t) => defineArrayMember({ type: t.name })),
  options: { insertMenu: { groups: SECTION_GROUPS, views: [{ name: "list" }] } },
  validation: (r) => r.required().min(1),
});

/** `DocBase`: `_type`, `slug`, `title`, `seo`, `sections` (+ `language`). */
function pageBuilderDoc(
  name: string,
  title: string,
  icon: ComponentType,
  fields: FieldDefinition[],
  subtitle: (doc: Record<string, unknown>) => string,
) {
  return defineType({
    name,
    title,
    type: "document",
    icon,
    groups: GROUPS,
    fields: [
      languageField,
      defineField({
        name: "title",
        type: "string",
        group: "content",
        validation: (r) => r.required(),
      }),
      defineField({
        name: "slug",
        type: "slug",
        group: "content",
        description: 'URL segment under the type\'s base path. The home page is "home".',
        options: { source: "title", isUnique: isUniquePerLanguage },
        validation: (r) => r.required(),
      }),
      ...fields.map((f) => ({ ...f, group: (f as { group?: string }).group ?? "content" })),
      defineField({ name: "seo", type: "seo", group: "seo", validation: (r) => r.required() }),
      defineField({
        name: "translationPending",
        title: "Translation pending",
        type: "boolean",
        group: "content",
        description:
          "On while parts of this translation are still in the base language: the site shows a “translation pending” notice. Turn off when the translation is complete.",
        initialValue: false,
      }),
      sectionsField,
    ],
    preview: {
      select: {
        title: "title",
        slug: "slug.current",
        language: "language",
        path: "path",
        kind: "kind",
        status: "status",
      },
      prepare: (doc: Record<string, unknown>) => ({
        title: doc.title as string,
        subtitle: `${String(doc.language ?? "en").toUpperCase()} · ${subtitle(doc)}`,
      }),
    },
  });
}

export const page = pageBuilderDoc(
  "page",
  "Page",
  DocumentIcon,
  [
    str("path", {
      required: true,
      description: "Route the page is served at, e.g. /safety. The home page is /.",
      regex: { pattern: /^\/[a-z0-9\-/]*$/, name: "a site path" },
    }),
  ],
  (d) => String(d.path ?? ""),
);

export const sport = pageBuilderDoc(
  "sport",
  "Sport",
  StarIcon,
  [
    str("sport", { required: true, description: "Sport registry key." }),
    text("summary", { required: true }),
    str("tagline", {
      required: true,
      description: 'One-liner for menus and tiles, e.g. "Lane cards, sets & galas".',
    }),
    pictogramField("pictogram", { required: true }),
    str("status", { required: true, list: SPORT_STATUSES, radio: true }),
    typed("theme", "sportTheme", { required: true }),
  ],
  (d) => `/sports/${String(d.slug ?? "")} · ${String(d.status ?? "")}`,
);

export const solution = pageBuilderDoc(
  "solution",
  "Solution",
  UsersIcon,
  [
    str("kind", { required: true, list: SOLUTION_KINDS, radio: true }),
    text("summary", { required: true }),
    pictogramField(),
  ],
  (d) => `/solutions/${String(d.slug ?? "")} · ${String(d.kind ?? "")}`,
);

export const resource = pageBuilderDoc(
  "resource",
  "Resource",
  RocketIcon,
  [
    text("summary", { required: true }),
    str("status", { required: true, list: RESOURCE_STATUSES, radio: true }),
  ],
  (d) => `/resources/${String(d.slug ?? "")} · ${String(d.status ?? "")}`,
);

export const legal = pageBuilderDoc(
  "legal",
  "Legal page",
  DocumentTextIcon,
  [
    text("summary", { required: true }),
    defineField({ name: "updated", type: "date", validation: (r) => r.required() }),
  ],
  (d) => `/legal/${String(d.slug ?? "")}`,
);

/* ---------------------------------------------------------------- navigation */

const eyebrow = str("eyebrow", { required: true });

/** `NavFeatured` is a union with a clashing `cta` field, so each variant is its own type. */
export const navFeaturedAi = defineType({
  name: "navFeaturedAi",
  title: "Featured: AI",
  type: "object",
  fields: [
    eyebrow,
    str("title", { required: true }),
    text("body", { required: true }),
    str("badge", { required: true }),
    str("href", { required: true }),
    str("cta", { required: true, title: "Action label" }),
  ],
});
export const navFeaturedPreview = defineType({
  name: "navFeaturedPreview",
  title: "Featured: preview",
  type: "object",
  fields: [
    eyebrow,
    typed("defaultPreview", "navPreview", { required: true }),
    text("note", { required: true }),
  ],
  preview: {
    select: { title: "eyebrow" },
    prepare: ({ title }) => ({ title, subtitle: "Preview rail" }),
  },
});
export const navFeaturedWhatsNew = defineType({
  name: "navFeaturedWhatsNew",
  title: "Featured: what's new",
  type: "object",
  fields: [
    eyebrow,
    objList(
      "items",
      "whatsNewItem",
      [
        str("label", { required: true }),
        str("title", { required: true }),
        text("body", { required: true }),
        str("href", { required: true }),
        str("badge"),
      ],
      { required: true },
    ),
  ],
  preview: {
    select: { title: "eyebrow" },
    prepare: ({ title }) => ({ title, subtitle: "What's new rail" }),
  },
});
export const navFeaturedTrust = defineType({
  name: "navFeaturedTrust",
  title: "Featured: trust",
  type: "object",
  fields: [
    eyebrow,
    str("title", { required: true }),
    text("body", { required: true }),
    typedList("links", "linkRef", { required: true }),
  ],
});
export const navFeaturedEngine = defineType({
  name: "navFeaturedEngine",
  title: "Featured: engine",
  type: "object",
  fields: [
    eyebrow,
    strList("steps", { required: true }),
    text("body", { required: true }),
    typed("cta", "linkRef", { required: true }),
  ],
  preview: {
    select: { title: "eyebrow" },
    prepare: ({ title }) => ({ title, subtitle: "Engine rail" }),
  },
});

const FEATURED_TYPES = [
  navFeaturedAi,
  navFeaturedPreview,
  navFeaturedWhatsNew,
  navFeaturedTrust,
  navFeaturedEngine,
];

export const navMenu = defineType({
  name: "navMenu",
  title: "Menu",
  type: "object",
  fields: [
    str("key", { required: true }),
    str("title", { required: true }),
    str("href", { description: "Direct link when the menu has no panel." }),
    str("badge"),
    objList(
      "groups",
      "navGroup",
      [
        str("key", { required: true }),
        str("title"),
        str("layout", {
          required: true,
          list: NAV_GROUP_LAYOUTS,
          description:
            "feature (one large volt tile) · tiles · list · numbered (01–06) · sportTiles (motif tiles) · helpTiles",
        }),
        num("columns", { list: [1, 2] }),
        typedList("items", "navItem", { required: true }),
        typed("link", "linkRef"),
      ],
      { preview: { select: { title: "title", subtitle: "layout" } } },
    ),
    defineField({
      name: "featured",
      type: "array",
      description: "The right-hand rail. At most one.",
      of: FEATURED_TYPES.map((t) => defineArrayMember({ type: t.name })),
      validation: (r) => r.max(1),
    }),
  ],
  preview: { select: { title: "title", subtitle: "href" } },
});

export const navigation = defineType({
  name: "navigation",
  title: "Navigation",
  type: "document",
  icon: MenuIcon,
  fields: [
    languageField,
    typedList("menus", "navMenu", { required: true }),
    typedList("footerLinks", "linkRef", {
      required: true,
      description: "Shown along the bottom of every open menu.",
    }),
    objList(
      "footer",
      "footerColumn",
      [str("heading", { required: true }), typedList("items", "navItem", { required: true })],
      { required: true, preview: { select: { title: "heading" } } },
    ),
    obj(
      "ctas",
      [
        typed("demo", "linkRef", { required: true }),
        typed("signIn", "linkRef", { required: true }),
      ],
      { required: true },
    ),
  ],
  preview: {
    select: { language: "language" },
    prepare: ({ language }: { language?: string }) => ({
      title: "Navigation",
      subtitle: (language ?? "en").toUpperCase(),
    }),
  },
});

export const siteSettings = defineType({
  name: "siteSettings",
  title: "Site settings",
  type: "document",
  icon: CogIcon,
  fields: [
    languageField,
    str("siteName", { required: true }),
    text("description", { required: true, description: "Default meta description." }),
    defineField({ name: "ogImage", type: "accessibleImage", title: "Default share image" }),
  ],
  preview: {
    select: { language: "language", title: "siteName" },
    prepare: ({ language, title }: { language?: string; title?: string }) => ({
      title: title ?? "Site settings",
      subtitle: (language ?? "en").toUpperCase(),
    }),
  },
});

export const DOCUMENT_TYPES = [page, sport, solution, resource, legal, navigation, siteSettings];
export const NAVIGATION_TYPES = [navMenu, ...FEATURED_TYPES];
