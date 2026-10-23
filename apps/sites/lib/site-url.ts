import type { SiteLocale } from "@academorix/domain";

/*
 * Pure helpers for rendering an academy site (ADR-0021). No I/O and type-only imports, so
 * scripts/site-url.test.mjs loads this file directly.
 */

const LOCALES: readonly SiteLocale[] = ["en", "ar", "ru"]; // = SITE_LOCALES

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

/** Arabic reads right to left. */
export const dirFor = (locale: SiteLocale): "rtl" | "ltr" => (locale === "ar" ? "rtl" : "ltr");

/** An https:// address, or null (logos, favicons and OG images are never other schemes). */
export function httpsUrl(raw: string | null | undefined): string | null {
  return raw && /^https:\/\/[^\s<>"'()]+$/.test(raw) ? raw : null;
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
