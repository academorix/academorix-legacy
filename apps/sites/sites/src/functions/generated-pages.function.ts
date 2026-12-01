import type {
  PublicSiteDocument,
  PublicSitePage,
  PublicSiteSection,
  SiteLiveData,
  SiteLiveItem,
  SiteLocale,
} from "@academorix/domain";

/*
 * The generated branch and programme pages (open decision G, recommended option): one page per
 * item of a published branches section (`/branches/<key>`) and per item of a published programmes
 * section (`/programmes/<key>`). The key is the API's opaque per-site key, so a page exists exactly
 * while the academy shows that record; any other key is a 404. Pure, type-only imports, so
 * scripts/__tests__/site-live.test.mjs loads this file directly.
 */

export type GeneratedLiveKind = "branch" | "programme";

/** Where each kind lives and which section kind feeds it. */
export const GENERATED_LIVE: Record<
  GeneratedLiveKind,
  { prefix: string; section: "branches" | "programmes" }
> = {
  branch: { prefix: "/branches", section: "branches" },
  programme: { prefix: "/programmes", section: "programmes" },
};

/** The API's public key: base64url, 12 characters today; anything else never names an item. */
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The key in `/branches/<key>` (case kept: keys are base64url), or null. */
export function generatedKey(path: string, kind: GeneratedLiveKind): string | null {
  const prefix = `${GENERATED_LIVE[kind].prefix}/`;
  if (!path.startsWith(prefix)) return null;
  const key = path.slice(prefix.length);
  return KEY.test(key) ? key : null;
}

/** The path of an item's generated page. */
export const generatedPath = (kind: GeneratedLiveKind, key: string): string =>
  `${GENERATED_LIVE[kind].prefix}/${key}`;

/**
 * Whether the academy left this kind on (Website settings, "Generated pages"; the document's
 * `generated` block). Absent means on: = `SITE_GENERATED_DEFAULTS` in @academorix/domain for these
 * two kinds (kept inline so this file stays free of value imports).
 */
export const generatedOn = (doc: PublicSiteDocument, kind: GeneratedLiveKind): boolean =>
  doc.generated?.[kind] !== false;

/**
 * Whether the published document has a section that can feed this kind and the kind is on
 * (cheap: no fetch). An off kind matches nothing: its paths are a 404 and leave the sitemap.
 */
export const hasGeneratedSource = (doc: PublicSiteDocument, kind: GeneratedLiveKind): boolean =>
  generatedOn(doc, kind) &&
  doc.pages.some((p) => p.sections.some((s) => s.kind === GENERATED_LIVE[kind].section));

export interface GeneratedItem {
  key: string;
  item: SiteLiveItem;
  /** The page that lists it (a page other than home when there is one: the breadcrumb's parent). */
  page: PublicSitePage;
  /** The section that lists it on that page (its register link, its fee choice). */
  section: PublicSiteSection;
}

/**
 * Every item of the published sections of a kind, once per key, in the document's order. The
 * live data names a section by id; a section the API did not answer for adds nothing.
 */
export function generatedItems(
  doc: PublicSiteDocument,
  live: SiteLiveData | null,
  kind: GeneratedLiveKind,
): GeneratedItem[] {
  if (!live || !generatedOn(doc, kind)) return [];
  const want = GENERATED_LIVE[kind].section;
  const out = new Map<string, GeneratedItem>();
  for (const page of doc.pages)
    for (const section of page.sections) {
      if (section.kind !== want) continue;
      const items = live.sections.find((x) => x.sectionId === section.id)?.items ?? [];
      for (const item of items) {
        if (!KEY.test(item.key)) continue;
        const seen = out.get(item.key);
        // Home lists a preview; the breadcrumb leads to the page that lists them all.
        if (!seen || (seen.page.path === "/" && page.path !== "/"))
          out.set(item.key, { key: item.key, item, page, section });
      }
    }
  return [...out.values()];
}

/** One generated item by key, or null (the page answers 404). */
export const generatedItem = (
  doc: PublicSiteDocument,
  live: SiteLiveData | null,
  kind: GeneratedLiveKind,
  key: string,
): GeneratedItem | null => generatedItems(doc, live, kind).find((g) => g.key === key) ?? null;

/** Every generated path of a site, branches first. */
export const generatedPaths = (doc: PublicSiteDocument, live: SiteLiveData | null): string[] =>
  (["branch", "programme"] as const).flatMap((kind) =>
    generatedItems(doc, live, kind).map((g) => generatedPath(kind, g.key)),
  );

/** The languages a generated page exists in: every language the site publishes, default first. */
export const generatedLocales = (doc: PublicSiteDocument): SiteLocale[] => [
  doc.defaultLocale,
  ...doc.locales.filter((l) => l !== doc.defaultLocale),
];

/** = src/functions/seo.function.ts `pageUrl` (kept here so this file stays free of value imports). */
function urlOf(origin: string, path: string, locale: SiteLocale, fallback: SiteLocale): string {
  const href = locale === fallback ? path : path === "/" ? `/${locale}` : `/${locale}${path}`;
  return `${origin}${href === "/" ? "" : href}`;
}

/** hreflang of a generated page: each published language plus `x-default`, on the primary host. */
export function generatedAlternates(
  origin: string,
  doc: PublicSiteDocument,
  path: string,
): Record<string, string> {
  const d = doc.defaultLocale;
  return {
    ...Object.fromEntries(generatedLocales(doc).map((l) => [l, urlOf(origin, path, l, d)])),
    "x-default": urlOf(origin, path, d, d),
  };
}

/** The absolute URL of a generated page in a language. */
export const generatedUrl = (
  origin: string,
  doc: PublicSiteDocument,
  path: string,
  locale: SiteLocale,
): string => urlOf(origin, path, locale, doc.defaultLocale);

/**
 * Sitemap entries for the generated pages (the shape of src/functions/seo.function.ts `sitemapEntries`): one per
 * page per published language, each listing every language and `x-default`. None outside
 * production, for a site marked "don't index", or without live data.
 */
export function generatedSitemapEntries(o: {
  doc: PublicSiteDocument;
  live: SiteLiveData | null;
  primaryHost: string;
  publishedAt: string | null;
  indexable: boolean;
}): { url: string; lastModified?: string; alternates: { languages: Record<string, string> } }[] {
  if (!o.indexable || o.doc.seo.noIndex || !o.live) return [];
  const origin = `https://${o.primaryHost}`;
  const lastModified =
    o.publishedAt && !Number.isNaN(Date.parse(o.publishedAt)) ? o.publishedAt : undefined;
  return generatedPaths(o.doc, o.live).flatMap((path) => {
    const languages = generatedAlternates(origin, o.doc, path);
    return generatedLocales(o.doc).map((l) => ({
      url: generatedUrl(origin, o.doc, path, l),
      ...(lastModified ? { lastModified } : {}),
      alternates: { languages },
    }));
  });
}
