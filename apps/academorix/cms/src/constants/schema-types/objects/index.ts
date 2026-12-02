/**
 * Shared object types: SEO, images, links, CTAs, navigation items and the small value objects
 * that stand in for TS shapes Sanity cannot store directly (mixed-type cells, `string[][]` rows,
 * `Record<Currency, number>`).
 */
import { defineField, defineType } from "sanity";

import { bool, iconField, num, pictogramField, str, strList, text } from "../helpers.constant";
import {
  CTA_VARIANTS,
  CURRENCIES,
  REQUIRED_CURRENCIES,
  NAV_PREVIEW_KINDS,
  PATTERNS,
  PERSONAS,
  PRODUCT_SCREENS,
  SHIP_STATUSES,
  SHOT_FRAMES,
  SPORT_HERO_VARIANTS,
  SPORT_MOTIONS,
  SPORT_TINTS,
} from "../lists.constant";

const HREF_RULE = {
  pattern: /^(\/|#|https?:\/\/|mailto:|tel:|console:\/|store:\/)/,
  name: "a path (/…), an anchor (#…), an absolute URL, a console link (console:/sign-up?plan=pro) or an Apps store link (store:/, resolved per build and left out where the store is closed)",
};

/** An image with hotspot/crop and required alt text. */
export const accessibleImage = defineType({
  name: "accessibleImage",
  title: "Image",
  type: "image",
  options: { hotspot: true },
  fields: [
    defineField({
      name: "alt",
      type: "string",
      title: "Alternative text",
      description: "Describe the image for screen readers. Required.",
      validation: (r) => r.required(),
    }),
  ],
});

/** `Seo` — title, description, noindex, plus an optional share image. */
export const seo = defineType({
  name: "seo",
  title: "SEO",
  type: "object",
  fields: [
    str("title", {
      required: true,
      max: 70,
      description: "Page <title>; the site name is appended.",
    }),
    defineField({
      name: "description",
      type: "text",
      rows: 3,
      validation: (r) => r.required().max(180).warning("Keep it under ~160 characters."),
    }),
    bool("noIndex", {
      title: "Hide from search",
      description: "Keep out of the sitemap and add noindex (stubs with no real content yet).",
    }),
    defineField({
      name: "ogImage",
      type: "accessibleImage",
      title: "Share image",
      description: "Optional. Coded OG images are used when empty.",
    }),
  ],
});

/** `LinkRef` */
export const linkRef = defineType({
  name: "linkRef",
  title: "Link",
  type: "object",
  fields: [str("label", { required: true }), str("href", { required: true, regex: HREF_RULE })],
  preview: { select: { title: "label", subtitle: "href" } },
});

/** `Cta` — a link with a visual weight. */
export const ctaLink = defineType({
  name: "ctaLink",
  title: "Action",
  type: "object",
  fields: [
    str("label", { required: true }),
    str("href", { required: true, regex: HREF_RULE }),
    str("variant", { list: CTA_VARIANTS, radio: true }),
  ],
  preview: { select: { title: "label", subtitle: "variant" } },
});

/** `SafetyPoint` — a short proof point beside a mockup. */
export const safetyPoint = defineType({
  name: "safetyPoint",
  title: "Point",
  type: "object",
  fields: [str("title", { required: true }), text("body", { required: true }), iconField()],
});

/**
 * `PriceTable` — a monthly amount per currency, integer minor units (fils, halalas, dirhams, baisa,
 * cents). BHD / KWD / OMR have three decimals: 25000 = BHD 25.000.
 */
export const priceTable = defineType({
  name: "priceTable",
  title: "Price (minor units)",
  type: "object",
  description:
    "Integer minor units: 14900 = 149.00 (KWD / BHD / OMR have 3 decimals: 25000 = 25.000). Authored per region, never FX-converted.",
  fields: CURRENCIES.map((c) =>
    num(c, { required: REQUIRED_CURRENCIES.includes(c), integer: true, min: 0 }),
  ),
  options: { columns: 3 },
});

/** One cell of a comparison table: a verdict or free text (`ComparisonCell`). */
export const comparisonCell = defineType({
  name: "comparisonCell",
  title: "Cell",
  type: "object",
  fields: [
    str("verdict", {
      required: true,
      radio: true,
      list: [
        { title: "Yes", value: "yes" },
        { title: "No", value: "no" },
        { title: "Partial", value: "partial" },
        { title: "Text", value: "text" },
      ],
    }),
    defineField({
      name: "text",
      type: "string",
      hidden: ({ parent }) => (parent as { verdict?: string } | undefined)?.verdict !== "text",
      validation: (r) =>
        r.custom((v, ctx) =>
          (ctx.parent as { verdict?: string } | undefined)?.verdict === "text" && !v
            ? "Text is required"
            : true,
        ),
    }),
  ],
  preview: {
    select: { verdict: "verdict", text: "text" },
    prepare: ({ verdict, text: t }: { verdict?: string; text?: string }) => ({
      title: verdict === "text" ? t : verdict,
    }),
  },
});

/** One cell of a pricing comparison (`PricingCell`: yes / no / a limit as text). */
export const pricingCell = defineType({
  name: "pricingCell",
  title: "Cell",
  type: "object",
  fields: [
    str("verdict", {
      required: true,
      radio: true,
      list: [
        { title: "Yes", value: "yes" },
        { title: "No", value: "no" },
        { title: "Text", value: "text" },
      ],
    }),
    defineField({
      name: "text",
      type: "string",
      hidden: ({ parent }) => (parent as { verdict?: string } | undefined)?.verdict !== "text",
    }),
  ],
  preview: {
    select: { verdict: "verdict", text: "text" },
    prepare: ({ verdict, text: t }: { verdict?: string; text?: string }) => ({
      title: verdict === "text" ? t : verdict,
    }),
  },
});

/** One row of a plain table (`string[]` — Sanity cannot store nested arrays directly). */
export const tableRow = defineType({
  name: "tableRow",
  title: "Row",
  type: "object",
  fields: [
    defineField({
      name: "cells",
      type: "array",
      of: [{ type: "string" }],
      validation: (r) => r.required().min(1),
    }),
  ],
  preview: {
    select: { cells: "cells" },
    prepare: ({ cells }: { cells?: string[] }) => ({ title: (cells ?? []).join(" · ") }),
  },
});

/** `SportTheme` — per-sport page theme. */
export const sportTheme = defineType({
  name: "sportTheme",
  title: "Theme",
  type: "object",
  options: { columns: 2 },
  fields: [
    str("heroVariant", { required: true, list: SPORT_HERO_VARIANTS }),
    str("motif", { required: true, list: PATTERNS }),
    str("tint", {
      required: true,
      list: SPORT_TINTS,
      description: "Programme colour for surfaces only — volt stays the action colour.",
    }),
    str("motion", { required: true, list: SPORT_MOTIONS }),
  ],
});

/** `NavPreview` — what a menu's right rail previews for an item. */
export const navPreview = defineType({
  name: "navPreview",
  title: "Preview",
  type: "object",
  fields: [
    str("kind", { required: true, list: NAV_PREVIEW_KINDS, radio: true }),
    defineField({
      name: "persona",
      type: "string",
      options: { list: PERSONAS },
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "persona",
    }),
    defineField({
      name: "proof",
      type: "string",
      description: "One line: the benefit the preview stands for.",
      hidden: ({ parent }) => {
        const kind = (parent as { kind?: string } | undefined)?.kind;
        return kind !== "persona" && kind !== "screen";
      },
    }),
    defineField({
      name: "sport",
      type: "string",
      description: "Sport slug.",
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "sport",
    }),
    defineField({
      name: "screen",
      type: "string",
      description: "A real product screenshot (apps/academorix/landing/public/product).",
      options: { list: PRODUCT_SCREENS },
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "screen",
    }),
    defineField({
      name: "alt",
      type: "string",
      title: "Screenshot description",
      description: "What the screenshot shows, for screen readers.",
      hidden: ({ parent }) => (parent as { kind?: string } | undefined)?.kind !== "screen",
    }),
  ],
});

/** `NavItem` — one navigation link. */
export const navItem = defineType({
  name: "navItem",
  title: "Link",
  type: "object",
  fields: [
    str("title", { required: true }),
    str("description"),
    str("href", { required: true, regex: HREF_RULE }),
    pictogramField("icon", { description: "Brand pictogram." }),
    iconField("glyph", {
      description: "A UI icon instead of a pictogram, when the pictogram set has no drawing.",
    }),
    str("badge"),
    str("product", {
      list: ["pay", "studio", "sites", "shop", "app", "ai"],
      description:
        "A named product: its menu row is one step larger than a capability's (the family's glyph, the app's icon or the AI mark).",
    }),
    str("avatar", {
      list: ["owner", "coach", "admin", "medical", "guardian", "athlete"],
      description: "A drawn role avatar at 36 px (the Solutions menu's By role rows).",
    }),
    str("motif", { list: PATTERNS, description: "Surface motif for sport tiles." }),
    defineField({ name: "preview", type: "navPreview" }),
    defineField({
      name: "image",
      type: "accessibleImage",
      title: "Preview photo",
      description:
        "Optional. A real, licensed photo for the menu preview (see the brand kit's photography direction); the screenshot preview shows until one is set. No stock photos of children.",
    }),
  ],
  preview: { select: { title: "title", subtitle: "href" } },
});

/**
 * `ProductShot` — a picture of a real screen in a frame. `src` is the picture shipped with the
 * site; an uploaded `image` replaces it. A shot never shows a real child.
 */
export const productShot = defineType({
  name: "productShot",
  title: "Product shot",
  type: "object",
  fields: [
    str("frame", {
      required: true,
      list: SHOT_FRAMES,
      description:
        "browser: a web page · window: the desktop app · phone: the app on an iPhone · android: Android-only things · tablet: the station · detail / stage: a fragment, no device",
    }),
    str("theme", {
      list: ["light", "dark"],
      description:
        "The screenshot's own theme (the frame follows it). Empty: read from the picture.",
    }),
    str("src", {
      required: true,
      description: "The picture shipped with the site, e.g. /shots/home/owner-overview.webp.",
      regex: { pattern: /^\/[a-z0-9/_-]+\.(webp|png|jpg)$/, name: "a site path to a picture" },
    }),
    defineField({
      name: "image",
      type: "accessibleImage",
      title: "Uploaded picture",
      description: "Optional. Replaces the shipped picture. Never a screen with a real child.",
    }),
    num("width", { required: true, integer: true, min: 1 }),
    num("height", { required: true, integer: true, min: 1 }),
    str("alt", { required: true, description: "What the screen shows, for screen readers." }),
    str("caption", { description: "One short sentence under the shot." }),
    str("url", { description: "The address in a browser frame's bar." }),
    str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped screen." }),
    bool("tray", {
      description: "Browser and window frames: a screen that stands alone sits in the pale tray.",
    }),
    strList("flush", {
      list: ["b", "r", "l"],
      description:
        "Browser and window frames: edges the section or card cuts (b bottom, r inline end, l inline start); straight, no shadow there.",
    }),
    num("crop", {
      min: 0.3,
      max: 1,
      description:
        "Phone frames: the zoomed phone cut by its card's bottom edge, showing this share of the phone (0.58 is the usual cut). Empty: the whole phone.",
    }),
    str("bar", {
      list: ["address", "none"],
      description:
        "Browser frames: address draws the bar with the address (an academy's own site); none keeps the frame bare. Empty: the bar only for an academy-site address.",
    }),
  ],
  preview: { select: { title: "alt", subtitle: "src" } },
});

/** `PhotoRef` — a photograph from the site's library by id; an uploaded image replaces it. */
export const photoRef = defineType({
  name: "photoRef",
  title: "Photo",
  type: "object",
  fields: [
    str("photo", {
      required: true,
      description:
        "Library id, e.g. img-037 (apps/academorix/landing/src/functions/marketing/photos.function.ts).",
      regex: { pattern: /^img-[0-9]{3}$/, name: "a library id (img-000)" },
    }),
    defineField({
      name: "image",
      type: "accessibleImage",
      title: "Uploaded photo",
      description: "Optional. Replaces the library photo. Only fictional or permitted people.",
    }),
    str("caption"),
  ],
  preview: { select: { title: "photo", subtitle: "caption" } },
});

export const SUPPORT_TYPES = [
  accessibleImage,
  productShot,
  photoRef,
  seo,
  linkRef,
  ctaLink,
  safetyPoint,
  priceTable,
  comparisonCell,
  pricingCell,
  tableRow,
  sportTheme,
  navPreview,
  navItem,
];
