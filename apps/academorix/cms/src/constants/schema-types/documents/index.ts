/**
 * Document types — mirrors `DocTypeMap`, `NavigationDoc` and `SiteSettingsDoc` in
 * `apps/academorix/landing/src/constants/marketing/content/schema/index.ts`.
 *
 * Every document carries a hidden `language` field (EN/AR, document-level localisation via
 * `@sanity/document-internationalization`). Slugs are unique per type *and* language, so the
 * Arabic translation of `/pricing` keeps the slug `pricing`.
 */
import DocumentIcon from "@sanity/icons/Document";
import DocumentTextIcon from "@sanity/icons/DocumentText";
import MenuIcon from "@sanity/icons/Menu";
import RocketIcon from "@sanity/icons/Rocket";
import StarIcon from "@sanity/icons/Star";
import UsersIcon from "@sanity/icons/Users";
import type { ComponentType } from "react";
import { defineArrayMember, defineField, defineType, type FieldDefinition } from "sanity";

import { isUniquePerLanguage, languageField } from "./shared.constant";
import { isRepoPinned, REPO_PINNED_NOTE } from "./repo-pinned.constant";
import { LIBRARY_DOCUMENT_TYPES, richText } from "./library.constant";
import { SECTION_TYPES } from "../sections";
import {
  bool,
  iconField,
  num,
  obj,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../helpers.constant";
import {
  NAV_BANNER_VISUALS,
  NAV_GROUP_LAYOUTS,
  RESOURCE_STATUSES,
  SOLUTION_KINDS,
  SPORT_STATUSES,
} from "../lists.constant";
import { siteSettings } from "./site-settings.constant";
import { CONSOLE_CONTENT_DOCUMENT_TYPES } from "./console-content.constant";
import { HELP_DOCUMENT_TYPES } from "./help.constant";

/** Document types rendered through the page builder (and translated per document). */
export const PAGE_BUILDER_TYPES = ["page", "sport", "solution", "resource", "legal"] as const;
/** Singletons: one fixed-id document per language (`navigation-en`, `siteSettings-ar`…). */
export const SINGLETON_TYPES = ["navigation", "siteSettings"] as const;

const GROUPS = [
  { name: "content", title: "Content", default: true },
  { name: "sections", title: "Sections" },
  { name: "seo", title: "SEO" },
];

export { isUniquePerLanguage, languageField } from "./shared.constant";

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
      "accountDeletionRequest",
      "linkGrid",
      "table",
      "stats",
      "comparison",
      "testimonials",
      "pricingTeaser",
      "appShowcase",
      "appBeta",
      "appDownloads",
      "desktopDownloads",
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
      "ratioGuard",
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
    title: "AI",
    of: ["aiTeaser"],
  },
  { name: "library", title: "Resource library", of: ["libraryList"] },
  {
    name: "solutions",
    title: "Solutions",
    of: [
      "solutionIndex",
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

export const page = {
  ...pageBuilderDoc(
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
  ),
  // The /legal index (`page-legal` and its translations) is served from the repo, never from the
  // dataset (`./repo-pinned.constant.ts`): read-only here. Every other page stays editable.
  readOnly: ({ document }: { document?: { _id?: string; slug?: { current?: string } } }) =>
    isRepoPinned("page", document?._id, document?.slug?.current),
};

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

/**
 * Read-only (`./repo-pinned.constant.ts`): the site serves every legal document from `apps/academorix/docs/src/internal/policies/legal/v1.0.2` in the
 * repo, never from the dataset. The type and its documents stay; only edits are switched off.
 */
export const legal = {
  ...pageBuilderDoc(
    "legal",
    "Legal page (read-only)",
    DocumentTextIcon,
    [
      text("summary", { required: true }),
      defineField({ name: "updated", type: "date", validation: (r) => r.required() }),
      defineField({
        name: "translationFinal",
        title: "Final in these languages",
        type: "array",
        of: [{ type: "string" }],
        options: { layout: "tags" },
        description:
          "Languages whose translation of this legal document is approved and final (e.g. ar): there the page has no “translation pending” notice and is indexed. Set on the English document; every other language stays a draft (English prevails).",
      }),
    ],
    (d) =>
      `/legal/${String(d.slug ?? "")} · read-only, from apps/academorix/docs/src/internal/policies/legal/v1.0.2`,
  ),
  description: REPO_PINNED_NOTE,
  readOnly: true,
};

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
        num("columns", { list: [1, 2, 3] }),
        typedList("items", "navItem", { required: true }),
        typed("link", "linkRef"),
        str("tagline", { description: "A product column's one-line pitch under its title." }),
        str("badge", { description: 'Status of the whole group, e.g. "Beta · by invitation".' }),
        pictogramField("icon", { description: "Pictogram beside the group's title." }),
        bool("below", {
          description:
            "Drawn under the other groups across the panel (the Solutions menu's For authorities row).",
        }),
        obj(
          "module",
          [
            str("title", { required: true }),
            str("badge", { description: 'Status chip word, e.g. "Module".' }),
            text("body", { required: true, rows: 2 }),
            typed("link", "linkRef", { required: true }),
            str("photo", {
              description:
                "Library photo id behind the play mark, e.g. img-069 (never a photo of a child: ACA-3126).",
            }),
            num("seconds", {
              integer: true,
              min: 1,
              description: "Length of the clip, in seconds.",
            }),
          ],
          {
            title: "Module card",
            description: "A card under the items (Coach Studio).",
            collapsed: true,
          },
        ),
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
    objList(
      "banners",
      "navBanner",
      [
        str("key", { required: true }),
        str("visual", {
          required: true,
          list: [...NAV_BANNER_VISUALS, "oversight"],
          description:
            "assistant: the AI mark · photo: a library photo · residency: the data map · oversight: the second-product band on night",
        }),
        str("photo", { description: "Library photo id when the visual is a photo, e.g. img-037." }),
        str("title", { required: true }),
        typed("link", "linkRef", { required: true }),
        text("body", { rows: 2, description: "One line beside the lockup (the oversight band)." }),
        str("badge", { description: 'Status chip words, e.g. "Beta · by invitation".' }),
        str("note", { description: "A short line under the action." }),
      ],
      {
        description: "Picture cards on the far side of the open menu (the 2026-11 header).",
        preview: { select: { title: "title", subtitle: "visual" } },
      },
    ),
    obj(
      "feature",
      [
        str("title", { required: true }),
        str("badge", { description: 'Status chip word, e.g. "Module".' }),
        text("body", { required: true, rows: 2 }),
        typed("link", "linkRef", { required: true }),
        str("photo", {
          description:
            "Library photo id behind the play mark, e.g. img-069 (never a photo of a child: ACA-3126).",
        }),
        num("seconds", { integer: true, min: 1, description: "Length of the clip, in seconds." }),
        str("visual", {
          list: ["photo", "fan"],
          description:
            "photo: the library photo (default) · fan: the sport cards of `fan`, fanned out (the Sports menu).",
        }),
        strList("fan", {
          description: "Menu item addresses whose pictograms the fanned cards carry.",
        }),
      ],
      {
        title: "Feature card",
        description: "The card on the far side of the columns (the Product menu: Coach Studio).",
        collapsed: true,
      },
    ),
    objList(
      "foot",
      "navFootLink",
      [
        str("label", { required: true }),
        str("href", { required: true }),
        iconField("glyph", { description: "A UI icon before the words." }),
        str("latest", {
          list: ["changelog"],
          description: "changelog: the newest changelog entry's title and date beside the link.",
        }),
      ],
      {
        description: "The menu's own footer row of links, under the columns.",
        preview: { select: { title: "label", subtitle: "href" } },
      },
    ),
    bool("plain", { description: "Plain links: no icon and no one-line job under each title." }),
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
      [
        str("heading", { required: true }),
        typedList("items", "navItem", { required: true }),
        typedList("extra", "navItem", {
          description: "Links under a hairline at the column's foot (Pricing, Download).",
        }),
      ],
      { required: true, preview: { select: { title: "heading" } } },
    ),
    typedList("legal", "navItem", {
      description: "The legal row's links (Privacy, Terms, Cookies, Delete account).",
    }),
    obj(
      "phoneFooter",
      [
        obj("page", [str("title", { required: true }), text("description", { required: true })], {
          required: true,
          title: "More page",
          description: "The More page's (/more) heading and its SEO fields.",
        }),
        objList(
          "groups",
          "navPhoneGroup",
          [
            str("key", {
              required: true,
              list: [
                "product",
                "scale",
                "solutions",
                "sports",
                "resources",
                "company",
                "trust",
              ].map((v) => ({
                title: v,
                value: v,
              })),
              description: "Stable id, never shown: the More page's anchor (/more#product).",
            }),
            str("heading", { required: true }),
            typedList("items", "navItem", {
              required: true,
              max: 6,
              description:
                "At most six. A new link reaches the phone footer only by replacing one of them.",
            }),
            typed("all", "navItem", {
              description:
                '"All product pages": the group\'s part of the More page; none when the six links cover the group.',
            }),
            typedList("more", "navItem", {
              required: true,
              description: "Every footer link of the group, as the More page lists them.",
            }),
          ],
          { required: true, max: 7, preview: { select: { title: "heading", subtitle: "key" } } },
        ),
      ],
      {
        title: "Phone footer",
        description:
          "The phone footer's seven closed groups and the More page that lists every footer link (ACA-2360).",
        collapsed: true,
      },
    ),
    objList(
      "productBar",
      "navProductBar",
      [
        str("href", {
          required: true,
          description: "The page's own address, e.g. /product/payments.",
        }),
        str("name", { required: true }),
        str("group", { required: true, description: "Sibling group key, e.g. money-and-growth." }),
        str("groupLabel", { required: true }),
        objList(
          "siblings",
          "navBarLink",
          [
            str("name", { required: true }),
            str("href", { required: true }),
            bool("coming"),
            str("brief", {
              description: "One line for the previous / next cards (may carry founding tokens).",
            }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "href" } } },
        ),
        obj("seeAll", [str("name", { required: true }), str("href", { required: true })], {
          required: true,
        }),
        objList(
          "topics",
          "navBarTopic",
          [
            str("label", { required: true }),
            str("id", { description: "Anchor id of the section on the same page." }),
            str("href", { description: "Another page, instead of an anchor." }),
            bool("coming"),
            bool("external"),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "id" } } },
        ),
        str("menu", {
          required: true,
          list: ["product", "solutions", "sports", "pricing", "resources", "company"],
          description: "The header menu lit on the page.",
        }),
        obj("help", [str("href", { required: true })], {
          description: "The Help Centre article (help.academorix.com).",
        }),
        str("brief", { description: "One-line job, for the previous / next cards." }),
        str("status", {
          description: 'Status chip words beside the name ("Beta · by invitation").',
        }),
        bool("coming", { description: "The page is not on sale yet: the name carries Coming." }),
        bool("dark", { description: "A page on night." }),
        bool("topicsProposed", { description: "The topics' words are proposals." }),
        typed("headerCta", "linkRef", { description: 'Replaces "Book a demo" in the header.' }),
        typed("barCta", "linkRef", { description: "The lime action of the stuck bar." }),
        str("lockup", {
          list: ["oversight", "pay", "studio", "sites", "shop"],
          description: "Draw the name with a product lockup.",
        }),
        str("exploreLabel", {
          description: 'The sibling group in the previous / next heading ("Keep exploring roles").',
        }),
      ],
      {
        description: "The product bar of every page that has one (PAGE-TYPES section 3).",
        preview: { select: { title: "name", subtitle: "href" } },
      },
    ),
    obj(
      "ctas",
      [
        typed("demo", "linkRef", { required: true }),
        typed("signIn", "linkRef", { required: true }),
        typed("startTrial", "linkRef", {
          required: true,
          description:
            'The header\'s primary action: the console sign-up that starts the free trial ("Start free trial", console:/sign-up).',
        }),
        typed("dashboard", "linkRef", {
          required: true,
          description:
            'Shown instead of sign in / start free trial to a visitor the console marks signed in ("Open dashboard", console:/).',
        }),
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

export const DOCUMENT_TYPES = [
  page,
  sport,
  solution,
  resource,
  legal,
  ...LIBRARY_DOCUMENT_TYPES,
  ...HELP_DOCUMENT_TYPES,
  ...CONSOLE_CONTENT_DOCUMENT_TYPES,
  navigation,
  siteSettings,
];
export const LIBRARY_SUPPORT_TYPES = [richText];
export { LIBRARY_TYPES } from "./library.constant";
export { CONSOLE_CONTENT_TYPES } from "./console-content.constant";
export { HELP_TYPES } from "./help.constant";
export const NAVIGATION_TYPES = [navMenu, ...FEATURED_TYPES];
