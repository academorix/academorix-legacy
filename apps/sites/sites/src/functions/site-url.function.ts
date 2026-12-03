import type { SiteLocale } from "@academorix/domain";

import { LOCALES, commaOf, isRtl } from "./locales.function.ts";

/*
 * Pure helpers for rendering an academy site (ADR-0021). No I/O and type-only imports, so
 * scripts/__tests__/site-url.test.mjs loads this file directly.
 */

/** The `[locale]` segment for "the site's default language" (unprefixed URLs rewrite to it). */
export const DEFAULT_SEGMENT = "_";

/** The request host as the API expects it: lowercase, no port, no trailing dot; null if unusable. */
export function normalizeHost(raw: string | null | undefined): string | null {
  const h = (raw ?? "").split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  return h && h.length <= 253 && /^[a-z0-9.-]+$/.test(h) ? h : null;
}

/** The language a `[locale]` segment asks for, or null for a segment that isn't one. */
export function localeFor(segment: string, fallback: SiteLocale): SiteLocale | null {
  if (segment === DEFAULT_SEGMENT) return fallback;
  return (LOCALES as readonly string[]).includes(segment) ? (segment as SiteLocale) : null;
}

/** The page path for the catch-all segments (`["about", "coaches"]` → `/about/coaches`). */
export function pathFrom(segments: string[] | undefined): string {
  return `/${(segments ?? []).join("/")}`;
}

/** A site-internal href in `locale` (the default language stays unprefixed); others unchanged. */
export function localizeHref(href: string, locale: SiteLocale, fallback: SiteLocale): string {
  if (!href.startsWith("/") || locale === fallback) return href;
  return href === "/" ? `/${locale}` : `/${locale}${href}`;
}

/** Arabic, Urdu and Persian read right to left. */
export const dirFor = (locale: SiteLocale): "rtl" | "ltr" => (isRtl(locale) ? "rtl" : "ltr");

/**
 * Our own domains: a COPY of `PLATFORM_DOMAINS` in @academorix/domain (platform-hosts.ts, ACA-3137
 * FLAG 9), the one source of truth; this file keeps type-only imports so its test loads it directly,
 * and scripts/__tests__/site-url.test.mjs fails when the copy differs. An academy's logo, favicon or share image is a URL the visitor's browser
 * fetches by itself, and while the sites live under academorix.com that fetch carries the
 * visitor's session cookie to any host under it (ADR-0021 §4, review S4). So an image may never
 * point at one of our hosts — the API, the console, sign-in — only at `OWN_IMAGE_HOSTS`.
 */
export const OWN_DOMAINS: readonly string[] = [
  "academorix.com",
  "academorix.app",
  "academorix.dev",
  "academorix.online",
  "academorix.site",
];

/**
 * Hosts under our domains that only serve public files. Empty today: uploaded logos are served
 * from the brand-assets bucket's own public address, which is not under our domains. Add the
 * file host here (exact name) if that ever moves under one.
 */
export const OWN_IMAGE_HOSTS: readonly string[] = [];

/** True when `hostname` is one of our own hosts that an academy image must not point at. */
export function isOwnHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (OWN_IMAGE_HOSTS.includes(h)) return false;
  return OWN_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}

/**
 * An https:// address safe to load as an image, or null: logos, favicons and share images are
 * never another scheme, never carry credentials, and never point at our own hosts.
 */
export function httpsUrl(raw: string | null | undefined): string | null {
  if (!raw || !/^https:\/\/[^\s<>"'()]+$/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || isOwnHost(u.hostname)) return null;
  return raw;
}

/** A brand colour safe for a CSS custom property (hex or oklch()), else null. */
export function safeColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim();
  return /^#[0-9a-f]{3,8}$/i.test(v) || /^oklch\([0-9.%\s/+-]+\)$/i.test(v) ? v : null;
}

/** Plain-text body → paragraphs (blank lines separate them). */
export function paragraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** The non-empty parts as one line: "12 Al Wasl Road, Dubai" / "شارع الوصل، دبي". */
export function joinParts(parts: readonly string[], locale: SiteLocale): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(commaOf(locale));
}

/**
 * The path of the server-rendered not-found view. `notFound()` in a page gives a real 404, but
 * Next sends an empty document for it and draws the message in the browser; the Worker entry
 * (src/functions/edge-request.function.ts `notFoundViewRequest`) asks the app for this path instead and sends its
 * HTML with the 404 status. `~` is not allowed in an academy's page paths, so it never collides.
 */
export const NOT_FOUND_VIEW_PATH = "/~not-found";
