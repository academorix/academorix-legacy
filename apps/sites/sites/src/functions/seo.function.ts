import type {
  PublicSiteDocument,
  SiteDocument,
  SiteLiveData,
  SiteLiveItem,
  SiteLocale,
  SitePage,
  SiteText,
} from "@academorix/domain";

import { parseColor, textOn, toHex } from "./color.function.ts";
import { generatedOn, generatedPath, generatedUrl } from "./generated-pages.function.ts";
import { isSiteImageKey, siteImageSrc } from "./site-image.function.ts";
import { CLASSIC_LOCALES, LOCALES, OG_LOCALE } from "./locales.function.ts";

/*
 * Search and share rules for an academy site (SEO / GEO audit 2026-11-11). Pure, type-only
 * imports, so scripts/__tests__/site-seo.test.mjs loads this file directly.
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

/** The width a share picture is asked at: the largest page variant (1600, same-origin `/~img/`). */
export const SHARE_PICTURE_WIDTH = 1600;

/**
 * The picture a shared link shows: the academy's own website picture it chose (`ogImageKey`, the
 * same-origin `/~img/` address at 1600 on the primary host), else the https address it set
 * (already checked by `httpsUrl`), else the page's generated card (`shareCardUrl`: name, logo,
 * brand colour). A key the public site no longer carries (the picture was removed, withdrawn or
 * never public) simply is not here, so the page falls to the next choice.
 */
export function shareImage(o: {
  ogImageKey?: string | null;
  ogImage: string | null;
  generated: string;
  origin: string;
}): ShareImage {
  // Only the academy's own pictures (`img_`), never a coach's photo key (`stf_`).
  if (isSiteImageKey(o.ogImageKey) && o.ogImageKey.startsWith("img_"))
    return {
      url: `${o.origin.replace(/\/+$/, "")}${siteImageSrc(o.ogImageKey, SHARE_PICTURE_WIDTH)}`,
      card: "summary_large_image",
      ...SHARE_CARD_SIZE,
    };
  return { url: o.ogImage ?? o.generated, card: "summary_large_image", ...SHARE_CARD_SIZE };
}

/**
 * The picture a shared link of a CLASSIC site (no revamp document) shows: its chosen picture or
 * address as on a revamped site, else its logo (small card), else the frame's fallback mark. The
 * generated card (SEO-T09) belongs to the revamp (ACA-709, sites-revamp lane); a classic document
 * stays byte for byte as it was (plan sites-builder §11, the Worker smoke's classic snapshots).
 */
export function classicShareImage(o: {
  ogImageKey?: string | null;
  ogImage: string | null;
  logo: string | null;
  origin: string;
}): ShareImage {
  const fallback = `${o.origin.replace(/\/+$/, "")}${DEFAULT_SHARE_IMAGE}`;
  const chosen = shareImage({ ...o, generated: fallback });
  if (chosen.url !== fallback || !o.logo) return chosen;
  return { url: o.logo, card: "summary" };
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
  return `${(at > max * 0.5 ? room.slice(0, at) : room).replace(/[\s,.;:–—،؛-]+$/u, "")}…`;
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
    const s = clipText(t.replace(/\p{Extended_Pictographic}|‍|️/gu, ""), max);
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
 * closed one. (Same list as apps/academorix/landing/src/functions/marketing/ai-crawlers.function.ts.)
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

/**
 * The one switch for search engines, AI crawlers and llms.txt alike: open only for a known host, a
 * site not marked "don't index", in production (`robotsFile` closes on exactly the opposite;
 * scripts/__tests__/site-seo.test.mjs holds the two together). Whether AI crawlers should follow it or have a
 * switch of their own is an owner decision; until then the site's own switch decides.
 */
export const siteOpen = (o: {
  primaryHost: string | null;
  noIndex: boolean;
  indexable: boolean;
}): boolean => !!o.primaryHost && !o.noIndex && o.indexable;

/** What Google's verification value looks like (the same rule as the domain's, by hand: this file only imports types). */
const GOOGLE_CODE = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * Google Search Console's verification code for an academy served on its own address (row
 * SEO-T11): drawn as `<meta name="google-site-verification">` only on the site's PRIMARY host,
 * and only while the site is open to search engines (the same switch as robots.txt, `siteOpen`:
 * a closed site, a staging or preview deployment and an unknown host draw nothing). The value is
 * public by nature (it is in the page source) but is still never logged. Null = draw nothing.
 */
export function googleVerificationFor(o: {
  site: { seo?: { googleVerification?: string | null; noIndex?: boolean } };
  /** The host the visitor asked for. */
  host: string | null;
  primaryHost: string | null;
  indexable: boolean;
}): string | null {
  const value = o.site.seo?.googleVerification;
  if (typeof value !== "string" || !GOOGLE_CODE.test(value)) return null;
  if (!o.host || !o.primaryHost || o.host.toLowerCase() !== o.primaryHost.toLowerCase())
    return null;
  return siteOpen({
    primaryHost: o.primaryHost,
    noIndex: !!o.site.seo?.noIndex,
    indexable: o.indexable,
  })
    ? value
    : null;
}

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

// --- llms.txt ------------------------------------------------------------------------------------

const textOf = (t: SiteText | null | undefined, locale: SiteLocale, fallback: SiteLocale): string =>
  (t?.[locale]?.trim() || t?.[fallback]?.trim() || "").replace(/\s+/g, " ");

/** A link label: one line, no brackets (they would end the link early). */
const linkLabel = (t: string): string => t.replace(/[[\]]/g, "");

const shorten = (t: string, max: number): string =>
  t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;

const PUBLIC_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** "ages 5 to 12", "ages 5 and up", "up to age 12", or "". */
function agesLine(item: SiteLiveItem): string {
  const min = Number.isInteger(item.minAge) && item.minAge! >= 0 ? item.minAge! : null;
  const max = Number.isInteger(item.maxAge) && item.maxAge! >= 0 ? item.maxAge! : null;
  if (min !== null && max !== null) return `ages ${min} to ${max}`;
  if (min !== null) return `ages ${min} and up`;
  return max !== null ? `up to age ${max}` : "";
}

/** The items of a published branches or programmes section, once per key, in the document's order. */
function sectionItems(
  doc: PublicSiteDocument,
  live: SiteLiveData | null,
  kind: "branches" | "programmes",
): SiteLiveItem[] {
  const out = new Map<string, SiteLiveItem>();
  for (const page of doc.pages)
    for (const section of page.sections) {
      if (section.kind !== kind) continue;
      for (const item of live?.sections.find((x) => x.sectionId === section.id)?.items ?? [])
        if (PUBLIC_KEY.test(item.key) && !out.has(item.key)) out.set(item.key, item);
    }
  return [...out.values()];
}

/**
 * `/llms.txt` for an academy site (audit A10): a plain-text summary for AI assistants, built from
 * the published document and the public live data only: name, description, languages, sports,
 * branches and programmes (the academy's own words, ages, address) and links to its public pages,
 * the contact page included. No person appears: no coach, family or athlete, no phone, email or
 * price. Null (answered 404) when the site is closed to crawlers, by the same switch as robots.txt.
 * The headings are English; the academy's words stay in its default language.
 */
export function llmsTxt(o: {
  name: string;
  site: SiteDocument;
  primaryHost: string | null;
  indexable: boolean;
  /** A redesigned site's public document: its languages, branches and programmes. */
  v2?: PublicSiteDocument | null;
  live?: SiteLiveData | null;
  /**
   * Whether the sport registry knows a key (the route passes `isRegistrySport`): a key it doesn't
   * know is left out, as on the page and in the JSON-LD, never written raw.
   */
  knows?: (key: string) => boolean;
}): string | null {
  if (
    !siteOpen({ primaryHost: o.primaryHost, noIndex: !!o.site.seo.noIndex, indexable: o.indexable })
  )
    return null;
  const origin = siteOrigin(o.primaryHost!);
  const d = o.site.defaultLocale;
  const enabled = o.v2?.locales ?? null;
  const description = textOf(o.site.seo.description, d, d);
  const home = o.site.pages.find((p) => p.path === "/");
  const lines = [`# ${linkLabel(o.name.replace(/\s+/g, " ").trim())}`, ""];
  if (description) lines.push(`> ${description}`, "");
  lines.push(`Official website: ${origin}`, "");
  const languages = home ? pageLocales(home, d, enabled) : [];
  if (languages.length > 1)
    lines.push(
      "## Languages",
      ...languages.map((l) => `- ${l}: ${pageUrl(origin, "/", l, d)}`),
      "",
    );
  const knows = o.knows ?? (() => true);
  /** An item's sports the registry knows, each as a word (`track_and_field` → "track and field"). */
  const sportWords = (keys: readonly unknown[] | null | undefined): string[] => {
    const words: string[] = [];
    for (const s of keys ?? []) {
      const word = typeof s === "string" && knows(s) ? s.replace(/[_-]+/g, " ").trim() : "";
      if (word && !words.includes(word)) words.push(word);
    }
    return words;
  };
  const branches = o.v2 ? sectionItems(o.v2, o.live ?? null, "branches") : [];
  const programmes = o.v2 ? sectionItems(o.v2, o.live ?? null, "programmes") : [];
  const sports = sportWords([...branches, ...programmes].flatMap((item) => item.sports ?? []));
  if (sports.length) lines.push("## Sports", ...sports.map((s) => `- ${s}`), "");
  const listed = (
    heading: string,
    items: SiteLiveItem[],
    kind: "branch" | "programme",
    detail: (item: SiteLiveItem) => string[],
  ) => {
    const rows = items.flatMap((item) => {
      const label = linkLabel(textOf(item.label, d, d));
      if (!label || !o.v2) return [];
      const link = generatedOn(o.v2, kind)
        ? `[${label}](${generatedUrl(origin, o.v2, generatedPath(kind, item.key), d)})`
        : label;
      const more = detail(item).filter(Boolean).join("; ");
      return [`- ${link}${more ? `: ${more}` : ""}`];
    });
    if (rows.length) lines.push(heading, ...rows, "");
  };
  listed("## Branches", branches, "branch", (i) => [
    shorten(textOf(i.address, d, d), 160),
    ...(sportWords(i.sports).length ? [`sports: ${sportWords(i.sports).join(", ")}`] : []),
  ]);
  listed("## Programmes", programmes, "programme", (i) => [
    agesLine(i),
    shorten(textOf(i.description, d, d), 200),
  ]);
  const pages = o.site.pages.filter((p) => !p.seo?.noIndex);
  const pageLine = (p: SitePage) =>
    `- [${linkLabel(textOf(p.title, d, d) || p.path)}](${pageUrl(origin, p.path, d, d)})`;
  if (pages.length) lines.push("## Pages", ...pages.map(pageLine), "");
  const contact = pages.filter((p) => p.sections.some((s) => s.kind === "contact"));
  if (contact.length) lines.push("## Contact", ...contact.map(pageLine), "");
  return `${lines.join("\n").trimEnd()}\n`;
}
