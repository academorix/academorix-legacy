import type { Metadata, Viewport } from "next";
import { stegaClean } from "next-sanity";

import { LOCALE_META, LOCALES, localePath, type Locale } from "@/lib/i18n/locale";
import { urlFor } from "@/lib/sanity/image";

import type { AnyDoc, SanityImageRef, Seo, SiteSettingsDoc } from "./content";
import { getSiteSettings, pathOf } from "./content";
import { SITE_NAME, SITE_URL, absoluteUrl } from "./site";
import { BRAND_GROUND, manifestPath, siteIcons } from "./web-app";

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

/** Site-wide defaults for one locale's root layout; each page's own SEO overrides them. */
export async function siteMetadata(locale: Locale): Promise<Metadata> {
  const settings = await getSiteSettings(locale);
  const image = shareImage(settings.ogImage);
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: stegaClean(settings.seoDefaults.title), template: `%s | ${SITE_NAME}` },
    description: stegaClean(settings.description),
    openGraph: { locale: LOCALE_META[locale].ogLocale, ...(image ? { images: [image] } : {}) },
    icons: siteIcons,
    manifest: manifestPath(locale),
    applicationName: SITE_NAME,
  };
}

export const siteViewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: BRAND_GROUND.paper },
    { media: "(prefers-color-scheme: dark)", color: BRAND_GROUND.night },
  ],
};

/**
 * Per-document metadata: title, description, canonical + hreflang alternates, Open Graph,
 * robots. Values are `stegaClean`ed so visual-editing markers never reach `<head>`.
 */
export function docMetadata(
  doc: AnyDoc,
  opts?: { absoluteTitle?: boolean; locale?: Locale },
): Metadata {
  return pathMetadata(pathOf(doc), doc.seo, opts);
}

/** Metadata for any page served at `base` (an English path) with its own SEO fields. */
export function pathMetadata(
  base: string,
  seo: Seo,
  opts?: { absoluteTitle?: boolean; locale?: Locale; type?: "website" | "article" },
): Metadata {
  const locale = opts?.locale ?? "en";
  const url = absoluteUrl(localePath(base, locale));
  const title = stegaClean(seo.title);
  const description = stegaClean(seo.description);
  const image = shareImage(seo.ogImage);
  return {
    title: opts?.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: url, languages: languageAlternates(base) },
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      type: opts?.type ?? "website",
      locale: LOCALE_META[locale].ogLocale,
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => LOCALE_META[l].ogLocale),
      ...(image ? { images: [image] } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      ...(image ? { images: [image.url] } : {}),
    },
    robots: seo.noIndex ? { index: false, follow: true } : undefined,
  };
}

/** Organization JSON-LD; the description is `siteSettings.seoDefaults`. */
export function organizationLd(settings: SiteSettingsDoc) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: absoluteUrl("/brand/wordmark.light.svg"),
    description: stegaClean(settings.seoDefaults.organizationDescription),
    email: settings.contact.email,
    ...(settings.social?.length ? { sameAs: settings.social.map((s) => s.url) } : {}),
  };
}

/** SoftwareApplication JSON-LD for the home page; the description is `siteSettings.seoDefaults`. */
export function softwareLd(settings: SiteSettingsDoc) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "iOS, Android, Web",
    url: SITE_URL,
    description: stegaClean(settings.seoDefaults.softwareDescription),
    offers: { "@type": "Offer", url: absoluteUrl("/pricing"), priceCurrency: "AED" },
  };
}
