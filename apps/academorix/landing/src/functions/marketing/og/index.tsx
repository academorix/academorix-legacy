import { ADD_ONS, type AddOnId } from "@/src/functions/marketing/plan-facts.function";
import { stegaClean } from "next-sanity";

import {
  PRERENDERED_LOCALES,
  copyLocale,
  isCopyLocale,
  type CopyLocale,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { fill } from "@/src/constants/marketing/copy.constant";
import { SHARE_LABELS } from "@/src/functions/share/labels.function";
import { resolveShare } from "@/src/functions/share/resolve.function";

import {
  COLLECTIONS,
  collectionOfHub,
  getAll,
  getLibrary,
  getLibraryEntry,
  getPage,
  getSiteSettings,
  pathOf,
  type AnyDoc,
  type DocType,
  type DocTypeMap,
  type LibraryDoc,
  type PostDoc,
  type PricingPlansSection,
} from "../../../constants/marketing/content";
import { SITE_NAME } from "../site.function";
import { renderOgCard, type OgCardInput } from "./card.function";
import { aed } from "./frames.function";
import { OG_COLORS, OG_CONTENT_TYPE, OG_SIZE } from "./tokens.function";

export { renderOgCard, clip, type OgCardInput } from "./card.function";
export { aed, type OgFrameKind } from "./frames.function";
export { OG_COLORS, OG_CONTENT_TYPE, OG_SIZE, type OgTint } from "./tokens.function";

/** The card's wordmark per locale. `alt` must be a static export (Next serialises it), so it is the English brand for every locale. */
const BRAND_NAME: Record<CopyLocale, string> = { en: SITE_NAME, ar: "أكاديموريكس", ru: SITE_NAME };

/** Drops a leading or trailing brand name from an SEO title — the card carries the wordmark. */
function cardTitle(seoTitle: string): string {
  const brand =
    /^(?:Academorix|أكاديموريكس)\s*[—–:|-]\s*|\s*[—–:|-]\s*(?:Academorix|أكاديموريكس)$/u;
  const t = seoTitle.replace(brand, "").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : seoTitle;
}

type CardOpts = {
  eyebrow?: string;
  badge?: string;
  tint?: string;
  subtitle?: string;
  /** A product frame, else the one the page's path calls for (`frameFor`). */
  frame?: OgCardInput["frame"];
};

/** The card's title for a document (also the image's alt text). */
const docCardTitle = (doc: AnyDoc | null, locale: Locale) =>
  cardTitle(stegaClean(doc?.seo.title ?? BRAND_NAME[copyLocale(locale)]));

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The longest headline a share picture sets large: longer ones fall back to the SEO title. */
const HEADLINE_MAX = 60;

/**
 * The product frame a page type carries (board LandOgTemplates). Always a part of the product
 * without a person's name in it: a timetable, today's sessions, best times, a price, the
 * data-residency facts. Pages with no product to show (an article, the legal pages) have none.
 */
function frameFor(path: string, doc: AnyDoc | null): OgCardInput["frame"] {
  const p = path.replace(/\/+$/, "") || "/";
  if (p === "/" || p.startsWith("/solutions")) return { kind: "today" };
  if (p === "/product" || p.startsWith("/product/")) return { kind: "schedule" };
  if (p.startsWith("/sports")) return { kind: "times" };
  if (p.startsWith("/pricing/add-ons/")) {
    const id = p.slice("/pricing/add-ons/".length).replace(/-/g, "_") as AddOnId;
    return { kind: "addon", addOn: id in ADD_ONS ? id : undefined, name: doc?.title };
  }
  if (p === "/pricing" || p === "/pricing/add-ons" || p === "/founding") return { kind: "price" };
  if (p.startsWith("/trust") || p === "/security" || p === "/safety") return { kind: "trust" };
  return undefined;
}

/**
 * The card for a content document; every word comes from the document. The title is the hero's
 * headline when it is short enough (else the SEO title) with the hero's marked word on the lime
 * marker; the subtitle is the SEO description; the eyebrow is the first of the hero's eyebrow,
 * the hero's headline and the document title that doesn't just repeat the title.
 */
export function renderDocOg(doc: AnyDoc | null, locale: Locale, opts: CardOpts = {}) {
  const first = doc?.sections[0] as
    | { eyebrow?: unknown; title?: unknown; titleMark?: unknown }
    | undefined;
  const headline = typeof first?.title === "string" ? stegaClean(first.title).trim() : "";
  const useHeadline = headline.length >= 6 && headline.length <= HEADLINE_MAX;
  const title = useHeadline ? headline : docCardTitle(doc, locale);
  const mark =
    useHeadline && typeof first?.titleMark === "string" ? stegaClean(first.titleMark) : undefined;
  const eyebrow = [opts.eyebrow, first?.eyebrow, first?.title, doc?.title]
    .map((e) => (typeof e === "string" ? stegaClean(e).trim() : ""))
    .find((e) => e && norm(e) !== norm(title));
  const path = doc ? pathOf(doc) : "/";
  return renderOgCard({
    locale,
    eyebrow: eyebrow ?? BRAND_NAME[copyLocale(locale)],
    title,
    mark,
    subtitle: opts.subtitle ?? stegaClean(doc?.seo.description),
    badge: stegaClean(opts.badge),
    tint: opts.tint,
    footnote: `academorix.com${path === "/" ? "" : path}`,
    frame: opts.frame ?? frameFor(path, doc),
  });
}

/**
 * Pricing's subtitle, from the page's own plans and labels: the cheapest monthly plan in AED
 * ("From AED 249 / month") and the first assurance ("15-day free trial, no card needed").
 */
async function pricingSubtitle(doc: AnyDoc | null, locale: Locale): Promise<string | undefined> {
  const section = doc?.sections.find((s): s is PricingPlansSection => s._type === "pricingPlans");
  const prices = (section?.plans ?? []).flatMap((p) => (p.monthly ? [p.monthly.AED] : []));
  if (!section || !prices.length) return undefined;
  const { labels } = await getSiteSettings(locale);
  const from = fill(labels.pricing.fromPerMonth, { price: aed(Math.min(...prices)) });
  return [from, section.assurances?.[0]].filter(Boolean).map(stegaClean).join(" · ");
}

/** `opengraph-image` exports for a fixed-path `page` document (`/pricing`, `/ar/ai`, …). */
export function pageOgImage(slug: string) {
  type Params = { params: Promise<{ locale: string }> };
  return {
    alt: BRAND_NAME.en,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    generateStaticParams: () => PRERENDERED_LOCALES.map((locale) => ({ locale })),
    async Image({ params }: Params) {
      const { locale } = await params;
      if (!isCopyLocale(locale))
        return renderOgCard({ locale: "en", eyebrow: BRAND_NAME.en, title: BRAND_NAME.en });
      const doc = await getPage("page", slug, locale);
      return renderDocOg(doc, locale, {
        subtitle: slug === "pricing" ? await pricingSubtitle(doc, locale) : undefined,
      });
    },
  };
}

type SlugParams = { params: Promise<{ locale: string; slug: string }> };
type CollectionType = Exclude<DocType, "page">;

/**
 * `opengraph-image` exports for `/<base>/[slug]` over every document of a type. `decorate`
 * adds type-specific touches (a sport's tint, a solution's card label).
 */
export function collectionOgImage<T extends CollectionType>(
  type: T,
  decorate?: (doc: DocTypeMap[T], locale: Locale) => CardOpts | Promise<CardOpts>,
) {
  return {
    alt: BRAND_NAME.en,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    // Metadata image routes don't inherit the layout's params, so every locale is listed here.
    async generateStaticParams() {
      return (
        await Promise.all(
          PRERENDERED_LOCALES.map(async (locale) =>
            (await getAll(type, locale)).map((d) => ({ locale, slug: d.slug })),
          ),
        )
      ).flat();
    },
    async Image({ params }: SlugParams) {
      const { locale, slug } = await params;
      if (!isCopyLocale(locale))
        return renderOgCard({ locale: "en", eyebrow: BRAND_NAME.en, title: BRAND_NAME.en });
      const doc = await getPage(type, slug, locale);
      return renderDocOg(doc, locale, doc && decorate ? await decorate(doc, locale) : {});
    },
  };
}

/** A sport's card: the sport's name as eyebrow, its programme tint, "planned" when on the roadmap. */
export const sportCard = async (doc: DocTypeMap["sport"], locale: Locale): Promise<CardOpts> => ({
  eyebrow: `${doc.title} · ${BRAND_NAME[copyLocale(locale)]}`,
  badge:
    doc.status === "roadmap"
      ? (await getSiteSettings(locale)).labels.sports.plannedCard
      : undefined,
  tint: OG_COLORS[doc.theme.tint],
  frame: { kind: "times" },
});

/** A solution's card: the hero's card label as eyebrow. */
export const solutionCard = (doc: DocTypeMap["solution"]): CardOpts => {
  const hero = doc.sections.find((s) => s._type === "solutionHero") as
    | { cardLabel?: string }
    | undefined;
  return { eyebrow: hero?.cardLabel };
};

type EntryParams = { params: Promise<{ locale: string; slug: string; entry: string }> };

/** A hub entry and its hub page, or nulls when the hub or the entry doesn't exist. */
async function libraryEntry(slug: string, entry: string, locale: Locale) {
  const collection = collectionOfHub(slug);
  const def = collection ? COLLECTIONS[collection] : null;
  if (!def) return { doc: null, hub: null };
  const [doc, hub] = await Promise.all([
    getLibraryEntry(def.type, entry, locale) as Promise<LibraryDoc | null>,
    getPage("resource", def.hub, locale),
  ]);
  return { doc, hub };
}

const libraryTitle = (doc: LibraryDoc | null, locale: Locale) =>
  stegaClean(doc?.seo.title ?? doc?.title ?? BRAND_NAME[copyLocale(locale)]);

/** `opengraph-image` exports for `/resources/<hub>/<entry>` (posts, guides, case studies, …). */
export function libraryOgImage() {
  return {
    alt: BRAND_NAME.en,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    async generateStaticParams() {
      const out: { locale: string; slug: string; entry: string }[] = [];
      for (const locale of PRERENDERED_LOCALES)
        for (const def of Object.values(COLLECTIONS)) {
          if (!def.detail) continue;
          const docs = (await getLibrary(def.type, locale)) as LibraryDoc[];
          for (const d of docs)
            if (!def.kind || (d as PostDoc).kind === def.kind)
              out.push({ locale, slug: def.hub, entry: d.slug });
        }
      return out;
    },
    async Image({ params }: EntryParams) {
      const { locale, slug, entry } = await params;
      if (!isCopyLocale(locale))
        return renderOgCard({ locale: "en", eyebrow: BRAND_NAME.en, title: BRAND_NAME.en });
      const { doc, hub } = await libraryEntry(slug, entry, locale);
      const minutes = doc?._type === "post" ? doc.readingMinutes : undefined;
      const { labels } = await getSiteSettings(locale);
      return renderOgCard({
        locale,
        eyebrow: stegaClean(hub?.title ?? BRAND_NAME[copyLocale(locale)]),
        title: libraryTitle(doc, locale),
        subtitle: stegaClean(doc?.seo.description || doc?.summary),
        badge: minutes ? fill(labels.library.readingTime, { minutes }) : undefined,
        footnote: `academorix.com/resources/${slug}`,
      });
    },
  };
}

type TokenParams = { params: Promise<{ locale: string; token: string }> };

/**
 * `opengraph-image` exports for `/s/<token>`: the shared achievement's card, drawn from the
 * server's snapshot only (its headline and detail; no photo, no place and no name, not even a
 * first name with an initial: PAGE-TYPES 22), in the sport's tint.
 * Rendered on request (tokens aren't known at build time); an expired or unknown token gets
 * a plain brand card.
 */
export function shareOgImage() {
  return {
    alt: BRAND_NAME.en,
    size: OG_SIZE,
    contentType: OG_CONTENT_TYPE,
    async Image({ params }: TokenParams) {
      const { locale, token } = await params;
      if (!isCopyLocale(locale))
        return renderOgCard({ locale: "en", eyebrow: BRAND_NAME.en, title: BRAND_NAME.en });
      const labels = SHARE_LABELS[copyLocale(locale)];
      const snap = await resolveShare(token);
      if (!snap)
        return renderOgCard({
          locale,
          eyebrow: labels.unavailableEyebrow,
          title: labels.unavailableTitle,
        });
      return renderOgCard({
        locale,
        eyebrow: [labels.kind[snap.kind], snap.sportName].filter(Boolean).join(" · "),
        title: snap.headline,
        subtitle: snap.detail || undefined,
        tint: OG_COLORS[snap.accent] ?? OG_COLORS.volt,
      });
    },
  };
}
