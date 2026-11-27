import type { SiteDocument, SiteLocale, SitePage } from "@academorix/domain";

import { parseColor, textOn, toHex } from "./color.ts";
import { classicTable } from "./labels.ts";

/*
 * Search and share rules for an academy site (SEO / GEO audit 2026-11-11). Pure, type-only
 * imports, so scripts/site-seo.test.mjs loads this file directly.
 *
 *   - Nothing outside production is indexable (C2).
 *   - One canonical host per site: every absolute URL is built from the site's primary host,
 *     whichever host the visitor asked for (C1).
 *   - Only what the academy published reaches a URL, a tag or a card. Nothing here names a person.
 */

const LOCALES: readonly SiteLocale[] = ["en", "ar", "ru"]; // = SITE_LOCALES

/** Only the production deployment may be indexed; staging, previews and local never are. */
export const indexableEnv = (appEnv: string | undefined): boolean =>
  ["production", "prod"].includes((appEnv ?? "").trim().toLowerCase());

/**
 * Where a visit to a moved host goes (ADR-0021 §4): the same path on the primary host, when the
 * API says the asked host is under an apex the sites have left; null otherwise. `path` is the
 * visited path as the browser asked it (`/ar/programs`).
 */
export function movedTo(
  found: { moved: boolean; primaryHost: string },
  host: string | null,
  path: string,
): string | null {
  if (!found.moved || !host || host === found.primaryHost) return null;
  return `https://${found.primaryHost}${path === "/" ? "" : path}`;
}

/** `https://<primary host>`, no trailing slash. */
export const siteOrigin = (primaryHost: string): string => `https://${primaryHost}`;

/** A site-internal href in `locale` (the default language stays unprefixed). = localizeHref */
const localized = (path: string, locale: SiteLocale, fallback: SiteLocale): string =>
  locale === fallback ? path : path === "/" ? `/${locale}` : `/${locale}${path}`;

/** The absolute URL of a page in a language, on the primary host (the home page has no slash). */
export function pageUrl(
  origin: string,
  path: string,
  locale: SiteLocale,
  fallback: SiteLocale,
): string {
  const href = localized(path, locale, fallback);
  return `${origin}${href === "/" ? "" : href}`;
}

/** Languages a page has a title in (the default language always). */
export const pageLocales = (page: SitePage, fallback: SiteLocale): SiteLocale[] =>
  LOCALES.filter((l) => l === fallback || !!page.title[l]?.trim());

/**
 * hreflang for a page: one absolute URL per language it exists in, plus `x-default` (the
 * default-language URL), all on the primary host.
 */
export function languageAlternates(
  origin: string,
  page: SitePage,
  fallback: SiteLocale,
): Record<string, string> {
  return {
    ...Object.fromEntries(
      pageLocales(page, fallback).map((l) => [l, pageUrl(origin, page.path, l, fallback)]),
    ),
    "x-default": pageUrl(origin, page.path, fallback, fallback),
  };
}

/** Open Graph territory when the academy's country is unknown. */
const DEFAULT_TERRITORY = classicTable<string>({ en: "AE", ar: "AE", ru: "RU" });

/** `og:locale` in `language_TERRITORY` form (`en_AE`) from the academy's ISO country. */
export function ogLocale(locale: SiteLocale, country: string | null | undefined): string {
  const cc = (country ?? "").trim().toUpperCase();
  return `${locale}_${/^[A-Z]{2}$/.test(cc) ? cc : DEFAULT_TERRITORY[locale]}`;
}

/**
 * The frame's own fallback share image (the Academorix mark; no academy content, no person),
 * answered when the generated card cannot be drawn.
 */
export const DEFAULT_SHARE_IMAGE = "/share-default.png";

/**
 * The generated share card of a page (SEO-T09, app/share-image.png). The dot in the address keeps
 * it out of next.config's page rewrite, which only takes dotless paths.
 */
export const SHARE_CARD_PATH = "/share-image.png";

/** Open Graph's large card: 1200 x 630. */
export const SHARE_CARD_SIZE = { width: 1200, height: 630 } as const;

/**
 * The generated card's address for a page in a language, on the primary host. `v` follows the
 * publish time, so a publish gives scrapers a new address instead of their cached card.
 */
export function shareCardUrl(o: {
  origin: string;
  path: string;
  locale: SiteLocale;
  publishedAt: string | null;
}): string {
  const q = new URLSearchParams({ p: o.path, l: o.locale });
  const at = o.publishedAt ? Date.parse(o.publishedAt) : Number.NaN;
  if (Number.isFinite(at)) q.set("v", at.toString(36));
  return `${o.origin}${SHARE_CARD_PATH}?${q}`;
}
/** The frame's own neutral tab icon, for an academy with no favicon and no logo. */
export const DEFAULT_ICON = "/icon-default.svg";

export interface ShareImage {
  url: string;
  /** A wide picture gets the large card; a logo or the fallback mark gets the small one. */
  card: "summary_large_image" | "summary";
  width?: number;
  height?: number;
}

/**
 * The picture a shared link shows: the image the academy set (already checked https by
 * `httpsUrl`), else the page's generated card (`shareCardUrl`: name, logo, brand colour).
 */
export function shareImage(o: { ogImage: string | null; generated: string }): ShareImage {
  return { url: o.ogImage ?? o.generated, card: "summary_large_image", ...SHARE_CARD_SIZE };
}

/** Scripts the card has faces for (Latin, Cyrillic, Arabic), plus digits, punctuation and marks. */
const DRAWABLE =
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Common}\p{Script=Inherited}\s]*$/u;

/** Cuts `text` to `max` characters at a word boundary, with an ellipsis; never mid-word. */
export function clipText(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const room = t.slice(0, max - 1);
  const at = room.lastIndexOf(" ");
  return `${(at > max * 0.5 ? room.slice(0, at) : room).replace(/[\s,.;:\u2013\u2014\u060c\u061b-]+$/u, "")}\u2026`;
}

/**
 * What the generated card says: the academy's name and, below it, the page's title (never on the
 * home page, never twice). Text the academy published only, never a person's picture. A text in a
 * script the card has no face for is left out rather than drawn as empty boxes; emoji are dropped.
 */
export function shareCardText(o: { name: string; pageTitle: string; home: boolean }): {
  name: string | null;
  title: string | null;
} {
  const tidy = (t: string, max: number): string | null => {
    const s = clipText(t.replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, ""), max);
    return s && DRAWABLE.test(s) ? s : null;
  };
  const name = tidy(o.name, 60);
  const title = o.home ? null : tidy(o.pageTitle, 80);
  return { name, title: title && title !== name ? title : null };
}

/** The card's ground when the academy's brand colour can't be read: the frame's dark ink. */
const NEUTRAL_GROUND = "#14161a";

/** The card's colours: the brand colour as the ground, white or ink text, whichever reads better. */
export function shareCardColors(brand: string | null | undefined): { ground: string; ink: string } {
  const ground = parseColor(brand) ?? parseColor(NEUTRAL_GROUND)!;
  return { ground: toHex(ground), ink: toHex(textOn(ground)) };
}

/** The tab icon: the academy's favicon, else its logo, else the neutral default. */
export const siteIcon = (favicon: string | null, logo: string | null): string =>
  favicon ?? logo ?? DEFAULT_ICON;

/**
 * AI crawlers named on purpose (audit L12). On an academy site they follow the academy's
 * "don't index" switch exactly as search engines do: allowed on an open site, blocked on a
 * closed one. (Same list as apps/web/lib/marketing/ai-crawlers.ts.)
 */
export const AI_CRAWLERS: readonly string[] = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "Bingbot",
  "CCBot",
];

export interface RobotsFile {
  rules: { userAgent: string | string[]; allow?: string; disallow?: string }[];
  sitemap?: string;
}

/**
 * robots.txt for a host. Closed (everything disallowed, AI crawlers named too) for an unknown
 * host, a site marked "don't index" and every deployment that isn't production. Open otherwise,
 * with the sitemap of the primary host only.
 */
export function robotsFile(o: {
  /** The site's primary host, or null for an unknown host. */
  primaryHost: string | null;
  noIndex: boolean;
  indexable: boolean;
}): RobotsFile {
  const agents = [...AI_CRAWLERS];
  if (!o.primaryHost || o.noIndex || !o.indexable)
    return {
      rules: [
        { userAgent: "*", disallow: "/" },
        { userAgent: agents, disallow: "/" },
      ],
    };
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: agents, allow: "/" },
    ],
    sitemap: `${siteOrigin(o.primaryHost)}/sitemap.xml`,
  };
}

export interface SitemapEntry {
  url: string;
  lastModified?: string;
  alternates: { languages: Record<string, string> };
}

/**
 * The sitemap: one entry per indexable page per language it exists in. Every entry lists all of
 * the page's languages (itself included) and `x-default`; `lastmod` is the publish time. Empty
 * for a site marked "don't index" or a deployment that isn't production.
 */
export function sitemapEntries(o: {
  site: SiteDocument;
  primaryHost: string;
  publishedAt: string | null;
  indexable: boolean;
}): SitemapEntry[] {
  if (!o.indexable || o.site.seo.noIndex) return [];
  const origin = siteOrigin(o.primaryHost);
  const d = o.site.defaultLocale;
  const lastModified =
    o.publishedAt && !Number.isNaN(Date.parse(o.publishedAt)) ? o.publishedAt : undefined;
  return o.site.pages
    .filter((p) => !p.seo?.noIndex)
    .flatMap((p) => {
      const languages = languageAlternates(origin, p, d);
      return pageLocales(p, d).map((l) => ({
        url: pageUrl(origin, p.path, l, d),
        ...(lastModified ? { lastModified } : {}),
        alternates: { languages },
      }));
    });
}
