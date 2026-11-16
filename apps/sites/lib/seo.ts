import type { SiteDocument, SiteLocale, SitePage } from "@academorix/domain";

import { CLASSIC_LOCALES, LOCALES, OG_LOCALE } from "./locales.ts";

/*
 * Search and share rules for an academy site (SEO / GEO audit 2026-11-11). Pure, type-only
 * imports, so scripts/site-seo.test.mjs loads this file directly.
 *
 *   - Nothing outside production is indexable (C2).
 *   - One canonical host per site: every absolute URL is built from the site's primary host,
 *     whichever host the visitor asked for (C1).
 *   - Only what the academy published reaches a URL, a tag or a card. Nothing here names a person.
 */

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

/**
 * Where the organisation hub's free address goes (board EditorHubDomain "status after"): once the
 * hub's own domain is live and the main address, the API names it as the hub's `host`
 * (= `primaryHost`), and a visit to any other address of the hub, the free `<slug>` one, goes to
 * the same page there. A temporary redirect, since the main address can be changed back. Null when
 * the visit is already on that host, or the host is unknown (a local server).
 */
export function hubForwardTo(
  found: { primaryHost: string },
  host: string | null | undefined,
  href: string,
): string | null {
  if (!host || !found.primaryHost || host === found.primaryHost) return null;
  return `https://${found.primaryHost}${href === "/" ? "" : href}`;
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

/**
 * The languages a page is offered in: the ones it has a title in (the default language always), and,
 * for a revamped site, only the ones the document enables (`doc.locales`, the one list the language
 * switcher, the hreflang links, the sitemap and the generated pages all follow). A language the
 * academy switched off is never offered, whatever its pages still hold. `enabled` is omitted for the
 * classic site, which has no such list and keeps its three languages (en, ar, ru) whatever else a
 * page holds. Order is the owner's (`LOCALES`).
 */
export const pageLocales = (
  page: SitePage,
  fallback: SiteLocale,
  enabled?: readonly SiteLocale[] | null,
): SiteLocale[] =>
  (enabled ? LOCALES : CLASSIC_LOCALES).filter(
    (l) => l === fallback || (!!page.title[l]?.trim() && (!enabled || enabled.includes(l))),
  );

/**
 * True when `locale` may be served: for the classic site only its three languages, else the default
 * language and the ones the document enables.
 */
export const localeEnabled = (
  enabled: readonly SiteLocale[] | null | undefined,
  locale: SiteLocale,
  fallback: SiteLocale,
): boolean =>
  enabled
    ? locale === fallback || enabled.includes(locale)
    : (CLASSIC_LOCALES as readonly string[]).includes(locale);

/**
 * hreflang for a page: one absolute URL per language it exists in, plus `x-default` (the
 * default-language URL), all on the primary host.
 */
export function languageAlternates(
  origin: string,
  page: SitePage,
  fallback: SiteLocale,
  enabled?: readonly SiteLocale[] | null,
): Record<string, string> {
  return {
    ...Object.fromEntries(
      pageLocales(page, fallback, enabled).map((l) => [l, pageUrl(origin, page.path, l, fallback)]),
    ),
    "x-default": pageUrl(origin, page.path, fallback, fallback),
  };
}

/**
 * `og:locale` in `language_TERRITORY` form (`en_AE`, `hi_AE`, `zh_CN`): the language's own part with
 * the academy's ISO country, else the language's usual territory (`hi_IN`).
 */
export function ogLocale(locale: SiteLocale, country: string | null | undefined): string {
  const cc = (country ?? "").trim().toUpperCase();
  const usual = OG_LOCALE[locale] ?? OG_LOCALE.en;
  return /^[A-Z]{2}$/.test(cc) ? `${usual.split("_")[0]}_${cc}` : usual;
}

/** The frame's own fallback share image (the Academorix mark; no academy content, no person). */
export const DEFAULT_SHARE_IMAGE = "/share-default.png";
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
 * The picture a shared link shows: the image the academy set, else its logo, else the frame's
 * fallback. `ogImage` and `logo` are already checked https (`httpsUrl`).
 */
export function shareImage(o: {
  ogImage: string | null;
  logo: string | null;
  origin: string;
}): ShareImage {
  if (o.ogImage) return { url: o.ogImage, card: "summary_large_image", width: 1200, height: 630 };
  if (o.logo) return { url: o.logo, card: "summary" };
  return {
    url: `${o.origin}${DEFAULT_SHARE_IMAGE}`,
    card: "summary_large_image",
    width: 1200,
    height: 630,
  };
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
  /** A revamped site's enabled languages (`doc.locales`); omitted for the classic site. */
  enabled?: readonly SiteLocale[] | null;
}): SitemapEntry[] {
  if (!o.indexable || o.site.seo.noIndex) return [];
  const origin = siteOrigin(o.primaryHost);
  const d = o.site.defaultLocale;
  const lastModified =
    o.publishedAt && !Number.isNaN(Date.parse(o.publishedAt)) ? o.publishedAt : undefined;
  return o.site.pages
    .filter((p) => !p.seo?.noIndex)
    .flatMap((p) => {
      const languages = languageAlternates(origin, p, d, o.enabled);
      return pageLocales(p, d, o.enabled).map((l) => ({
        url: pageUrl(origin, p.path, l, d),
        ...(lastModified ? { lastModified } : {}),
        alternates: { languages },
      }));
    });
}
