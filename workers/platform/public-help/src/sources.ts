/**
 * The public corpus's allow-list and its object keys (ADR 0083 section 6 "The data boundary", A1),
 * shared by the corpus builder (corpus.ts) and the Worker (retrieve.ts), so a source link can only
 * ever point at a public landing page or a Help Centre article.
 *
 * An object key is `<locale>/<host><path>.md` (`en/help.academorix.com/en/getting-started/owners.md`,
 * the home page as `/index`); the Worker turns a retrieved chunk's key back into its public URL.
 */

import { isPublicLocale, type PublicLocale } from "./locales.ts";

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
