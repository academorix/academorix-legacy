import type { MetadataRoute } from "next";
import { stegaClean } from "next-sanity";

import {
  DEFAULT_LOCALE,
  LOCALE_META,
  copyLocale,
  localePath,
  type CopyLocale,
  type Locale,
} from "@/src/functions/i18n/locale.function";

import { getSiteSettings } from "#constants/marketing/content/index";
import { SITE_NAME } from "./site.function";

/**
 * Brand grounds as hex (browsers read hex, not `oklch()`): paper `#f9fbf5` and night
 * `#090b08` — `--paper` / `--night` in `@academorix/brand/tokens.css`. The manifest and the
 * `theme-color` metas both read them from here.
 */
export const BRAND_GROUND = { paper: "#f9fbf5", night: "#090b08" } as const;

/**
 * The installable-web-app name per locale. The Arabic spelling is the brand kit's working
 * draft (ARABIC-REVIEW.md: "Brand name spelling — Brand System [TBD]") — the same spelling
 * the Arabic wordmark already uses; change both together once the native review signs off.
 */
const APP_NAME: Record<CopyLocale, string> = { en: SITE_NAME, ar: "أكاديموريكس", ru: SITE_NAME };

/** Icon files in `public/`, copied from the Academorix brand kit (`assets/icons`). */
export const APP_ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
  { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

/** The web app manifest for one locale (`/manifest.webmanifest`, `/ar/manifest.webmanifest`). */
export async function webManifest(locale: Locale): Promise<MetadataRoute.Manifest> {
  const settings = await getSiteSettings(locale);
  const start = localePath("/", locale);
  return {
    id: start,
    name: APP_NAME[copyLocale(locale)],
    short_name: APP_NAME[copyLocale(locale)],
    description: stegaClean(settings.description),
    lang: LOCALE_META[locale].htmlLang,
    dir: LOCALE_META[locale].dir,
    start_url: start,
    scope: start,
    display: "browser",
    // Night is the site's default theme, so the splash and the title bar open on night.
    background_color: BRAND_GROUND.night,
    theme_color: BRAND_GROUND.night,
    icons: APP_ICONS,
  };
}

/** `<link rel="icon">` set for both root layouts (files in `public/`, from the brand kit). */
export const siteIcons = {
  icon: [
    { url: "/favicon.ico", sizes: "48x48" },
    { url: "/favicon.svg", type: "image/svg+xml" },
    { url: "/favicon-16.png", type: "image/png", sizes: "16x16" },
    { url: "/favicon-32.png", type: "image/png", sizes: "32x32" },
    { url: "/favicon-48.png", type: "image/png", sizes: "48x48" },
  ],
  apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
};

/** Where each locale's manifest is served. */
export const manifestPath = (locale: Locale) =>
  locale === DEFAULT_LOCALE ? "/manifest.webmanifest" : `/${locale}/manifest.webmanifest`;
