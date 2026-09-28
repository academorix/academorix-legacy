import type { Metadata, Viewport } from "next";
import { stegaClean } from "next-sanity";

import { LOCALE_META, LOCALES, localePath, type Locale } from "@/lib/i18n/locale";
import { urlFor } from "@/lib/sanity/image";

import type { AnyDoc, SanityImageRef } from "./content";
import { getSiteSettings, pathOf } from "./content";
import { SITE_NAME, SITE_URL, absoluteUrl } from "./site";

/** A Sanity share image as Open Graph image metadata (1200×630, hotspot-aware). */
export function shareImage(image: SanityImageRef | undefined) {
  if (!image?.asset?._ref) return undefined;
  return {
    url: urlFor(image).width(1200).height(630).url(),
    width: 1200,
    height: 630,
    alt: stegaClean(image.alt),
  };
}

/** `hreflang` alternates for a base (English) path: every locale plus `x-default`. */
export function languageAlternates(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of LOCALES) out[LOCALE_META[l].htmlLang] = absoluteUrl(localePath(path, l));
  out["x-default"] = absoluteUrl(path);
  return out;
}

const TITLE: Record<Locale, { default: string; template: string }> = {
  en: { default: "Academorix — the operating system for sports academies", template: "%s | Academorix" },
  ar: { default: "Academorix — نظام التشغيل للأكاديميات الرياضية", template: "%s | Academorix" },
};

/** Site-wide defaults for one locale's root layout; each page's own SEO overrides them. */
export async function siteMetadata(locale: Locale): Promise<Metadata> {
  const settings = await getSiteSettings(locale);
  const image = shareImage(settings.ogImage);
  return {
    metadataBase: new URL(SITE_URL),
    title: TITLE[locale],
    description: stegaClean(settings.description),
    openGraph: { locale: LOCALE_META[locale].ogLocale, ...(image ? { images: [image] } : {}) },
  };
}

export const siteViewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfcf7" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0e0a" },
  ],
};

/**
 * Per-document metadata: title, description, canonical + hreflang alternates, Open Graph,
 * robots. Values are `stegaClean`ed so visual-editing markers never reach `<head>`.
 */
export function docMetadata(doc: AnyDoc, opts?: { absoluteTitle?: boolean; locale?: Locale }): Metadata {
  const locale = opts?.locale ?? "en";
  const base = pathOf(doc);
  const url = absoluteUrl(localePath(base, locale));
  const title = stegaClean(doc.seo.title);
  const description = stegaClean(doc.seo.description);
  const image = shareImage(doc.seo.ogImage);
  return {
    title: opts?.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: url, languages: languageAlternates(base) },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      type: "website",
      locale: LOCALE_META[locale].ogLocale,
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => LOCALE_META[l].ogLocale),
      ...(image ? { images: [image] } : {}),
    },
    twitter: { card: "summary_large_image", title, description, ...(image ? { images: [image.url] } : {}) },
    robots: doc.seo.noIndex ? { index: false, follow: true } : undefined,
  };
}

export const ORGANIZATION_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  url: SITE_URL,
  logo: absoluteUrl("/brand/wordmark.light.svg"),
  description: "The operating system for sports academies.",
};

export const SOFTWARE_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: SITE_NAME,
  applicationCategory: "BusinessApplication",
  operatingSystem: "iOS, Android, Web",
  url: SITE_URL,
  description:
    "Schedules, squads, attendance, progress, safeguarding and payments for sports academies — one app for coaches, families and athletes and a console for owners.",
  offers: { "@type": "Offer", url: absoluteUrl("/pricing"), priceCurrency: "AED" },
};
