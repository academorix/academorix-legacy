/**
 * The public corpus's allow-list and its object keys (ADR 0083 section 6 "The data boundary", A1),
 * shared by the corpus builder (corpus.ts) and the Worker (retrieve.ts), so a source link can only
 * ever point at a public landing page or a Help Centre article.
 *
 * An object key is `<locale>/<host><path>.md` (`en/help.academorix.com/en/getting-started/owners.md`,
 * the home page as `/index`); the Worker turns a retrieved chunk's key back into its public URL.
 */

import { isPublicLocale, PUBLIC_LOCALES, type PublicLocale } from "./locales.ts";
import {
  HELP_ARTICLE_PATHS,
  HELP_ARTICLE_TITLES,
  HELP_CENTRE_LOCALES,
  LANDING_PAGE_TITLES,
  type HelpCentreLocale,
} from "./published-pages.ts";

/** The only hosts the corpus may hold: the landing and the Help Centre. */
export const CORPUS_HOSTS = ["academorix.com", "help.academorix.com"] as const;

/** One of the corpus hosts. */
export type CorpusHost = "academorix.com" | "help.academorix.com";

const HOSTS: ReadonlySet<string> = new Set<string>(CORPUS_HOSTS);
const SAFE_PATH = /^\/(?:[A-Za-z0-9-]+(?:\/[A-Za-z0-9-]+)*)?$/;

/** A source link shown under an answer. */
export interface SourceLink {
  url: string;
  title: string;
}

/** The page's https URL on a corpus host, normalised; null when it is outside the allow-list. */
export function allowedUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!HOSTS.has(url.hostname) || url.search || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (!SAFE_PATH.test(path)) return null;
  url.pathname = path;
  return url;
}

/**
 * Whether a page enters the corpus as a title and a link only (A1): the landing's legal pages
 * (`/legal…`, `/trust`) and the Help Centre's privacy and data section.
 */
export function isLinkOnly(raw: string): boolean {
  const url = allowedUrl(raw);
  if (!url) return false;
  if (url.hostname === "help.academorix.com")
    return /^\/[A-Za-z-]+\/privacy-and-data(?:\/|$)/.test(url.pathname);
  return /^\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?(?:legal|trust|privacy|terms|cookies|dpa)(?:\/|$)/.test(
    url.pathname,
  );
}

/** The corpus object key of a page in `locale`; null when the URL is outside the allow-list. */
export function corpusKey(locale: PublicLocale, raw: string): string | null {
  const url = allowedUrl(raw);
  if (!url) return null;
  const path = url.pathname === "/" ? "/index" : url.pathname;
  return `${locale}/${url.hostname}${path}.md`;
}

const KEY = /^([A-Za-z-]+)\/(academorix\.com|help\.academorix\.com)(\/[A-Za-z0-9/-]+)\.md$/;

/** The public URL of a corpus object key; null for any key the corpus could not have written. */
export function urlOfKey(key: string): string | null {
  const m = KEY.exec(key);
  if (!m || !isPublicLocale(m[1])) return null;
  const path = m[3] === "/index" ? "/" : m[3]!;
  const url = allowedUrl(`https://${m[2]}${path}`);
  return url ? url.href : null;
}

/** A short title for a source link when the chunk carries none: the page's last path word. */
export function titleOfUrl(raw: string): string {
  const url = allowedUrl(raw);
  if (!url) return "";
  const last = url.pathname.split("/").filter(Boolean).at(-1);
  if (!last || isPublicLocale(last)) return url.hostname;
  const words = last.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The landing's URL prefix for a locale: none for English, else the lowercase tag (`/ar/pricing`,
 * `/zh-hans/pricing`, `/pt-br/pricing`), as apps/academorix/landing/src/functions/i18n/locale.function.ts serves it. Every
 * published landing page is served in all fifteen (one route tree); `__tests__/sources.test.ts`
 * keeps this in step with the landing's locale list.
 */
export function landingPrefix(locale: PublicLocale): string {
  return locale === "en" ? "" : `/${locale.toLowerCase()}`;
}

const LANDING_PREFIXES: ReadonlyMap<string, PublicLocale> = new Map(
  PUBLIC_LOCALES.filter((l) => l !== "en").map((l) => [l.toLowerCase(), l]),
);

/** The locales the landing's link-only legal pages are written in (the legal text is en and ar). */
const LEGAL_PAGE_LOCALES: ReadonlySet<PublicLocale> = new Set<PublicLocale>(["en", "ar"]);

const HELP_HOST = "help.academorix.com";

function helpHas(locale: string, path: string): boolean {
  if (!isHelpCentreLocale(locale)) return false;
  return HELP_ARTICLE_PATHS[locale].includes(path);
}

function isHelpCentreLocale(v: string): v is HelpCentreLocale {
  return (HELP_CENTRE_LOCALES as readonly string[]).includes(v);
}

/**
 * A retrieved page's link in the visitor's own language (ADR 0083 A2 corpus rule): the corpus
 * holds English and Arabic only, but the link points to the visitor's locale when that page is
 * published there, otherwise to the English one (the Arabic one for an Arabic visitor, when it
 * exists). Uses the static lists only (the landing's fifteen locales, the Help Centre's generated
 * article list), never a network call. A URL outside the allow-list is returned unchanged.
 *
 * @param raw - the retrieved page's public URL (from `urlOfKey`).
 * @param visitor - the request's locale.
 * @returns the URL to show.
 */
export function localizedSourceUrl(raw: string, visitor: PublicLocale): string {
  const url = allowedUrl(raw);
  if (!url) return raw;
  const [, first = "", ...rest] = url.pathname.split("/");
  if (url.hostname === HELP_HOST) {
    if (!isHelpCentreLocale(first)) return url.href;
    const path = rest.length ? `/${rest.join("/")}` : "/";
    const to = [visitor, "en"].find((l) => helpHas(l, path));
    if (!to) return url.href;
    return `https://${HELP_HOST}/${to}${path === "/" ? "" : path}`;
  }
  const stripped = LANDING_PREFIXES.has(first) ? `/${rest.join("/")}` : url.pathname;
  const path = stripped.replace(/\/+$/, "") || "/";
  const linkOnly = isLinkOnly(`https://${url.hostname}${path}`);
  const to = !linkOnly || LEGAL_PAGE_LOCALES.has(visitor) ? visitor : "en";
  const prefix = landingPrefix(to);
  return `https://${url.hostname}${prefix}${path === "/" && prefix ? "" : path}`;
}

/**
 * The title of a page a source link points at, in the language of that page (ACA-2997): a Help
 * Centre article's own title from its language file, a landing page's title from the landing's
 * dictionary for the URL's language (English where the dictionary has none, as the page itself
 * reads). The words come from the generated `published-pages.ts`, never from here. A page the
 * lists do not know keeps `fallback` (the retrieved chunk's title).
 *
 * @param raw - the link's URL, already in the visitor's language (`localizedSourceUrl`).
 * @param fallback - the title to keep when the page is not in the lists.
 * @returns the title to show.
 */
export function localizedSourceTitle(raw: string, fallback: string): string {
  const url = allowedUrl(raw);
  if (!url) return fallback;
  const [, first = "", ...rest] = url.pathname.split("/");
  if (url.hostname === HELP_HOST) {
    if (!isHelpCentreLocale(first)) return fallback;
    const path = rest.length ? `/${rest.join("/")}` : "/";
    return HELP_ARTICLE_TITLES[first][path] ?? fallback;
  }
  const locale = LANDING_PREFIXES.get(first) ?? "en";
  const stripped = LANDING_PREFIXES.has(first) ? `/${rest.join("/")}` : url.pathname;
  const path = stripped.replace(/\/+$/, "") || "/";
  return LANDING_PAGE_TITLES[locale][path] ?? LANDING_PAGE_TITLES.en[path] ?? fallback;
}

/**
 * The source links in the visitor's language (`localizedSourceUrl`), each URL once, best first,
 * each titled in the language of the page it points at (`localizedSourceTitle`).
 *
 * @param sources - the retrieved source links.
 * @param visitor - the request's locale.
 * @returns the links to show.
 */
export function localizeSources(
  sources: readonly SourceLink[],
  visitor: PublicLocale,
): SourceLink[] {
  const seen = new Set<string>();
  const out: SourceLink[] = [];
  for (const s of sources) {
    const url = localizedSourceUrl(s.url, visitor);
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ url, title: localizedSourceTitle(url, s.title) });
  }
  return out;
}
