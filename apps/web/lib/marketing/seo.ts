import type { Metadata, Viewport } from "next";
import { stegaClean } from "next-sanity";

import { LOCALE_META, LOCALES, localePath, type Locale } from "@/lib/i18n/locale";
import { urlFor } from "@/lib/sanity/image";

import type {
  AnyDoc,
  PricingCurrency,
  PricingPlansSection,
  SanityImageRef,
  Seo,
  SiteSettingsDoc,
} from "./content";
import { getPage, getSiteSettings, pathOf } from "./content";
import { mobileAppLd } from "./ld";
import { SITE_NAME, SITE_URL, STORE_URLS, absoluteUrl } from "./site";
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

const APP_STORE_ID = "6818081943";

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
    // Smart App Banner (backlog 11.6): iOS Safari offers to open/install the app; the numeric
    // App Store Connect Apple ID is public (apps/mobile/eas.json submit.production.ios.ascAppId).
    itunes: { appId: APP_STORE_ID },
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

/**
 * Currency of the JSON-LD offers: the locale's default display currency (the footer picker's
 * default in `components/marketing/preferences/currency.ts` — USD on English pages, AED on /ar).
 */
const LD_CURRENCY: Record<Locale, PricingCurrency> = { en: "USD", ar: "AED", ru: "USD" };

/** Minor units → a schema.org decimal price: 2900 → "29", 50 → "0.50". */
const ldPrice = (minor: number) => (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2);

/**
 * One schema.org `Offer` per plan on the pricing page, in the locale's default currency, priced
 * per month. A plan priced with the academy carries its "from" price as `minPrice`.
 */
export async function pricingOffers(locale: Locale) {
  const pricing = await getPage("page", "pricing", locale);
  const section = pricing?.sections.find(
    (s): s is PricingPlansSection => s._type === "pricingPlans",
  );
  const currency = LD_CURRENCY[locale];
  const url = absoluteUrl(localePath("/pricing", locale));
  const plans = section?.plans ?? [];
  const offers = plans.flatMap((plan) => {
    const monthly = plan.monthly?.[currency];
    const from = plan.fromPrice?.[currency];
    if (monthly === undefined && from === undefined) return [];
    return [
      {
        "@type": "Offer",
        name: stegaClean(plan.name),
        url,
        priceCurrency: currency,
        ...(monthly !== undefined ? { price: ldPrice(monthly) } : {}),
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          priceCurrency: currency,
          unitCode: "MON",
          ...(monthly !== undefined ? { price: ldPrice(monthly) } : { minPrice: ldPrice(from!) }),
        },
      },
    ];
  });
  const prices = plans.flatMap((p) => (p.monthly ? [p.monthly[currency]] : []));
  if (!offers.length || !prices.length) {
    return { "@type": "Offer", url, priceCurrency: currency };
  }
  return {
    "@type": "AggregateOffer",
    url,
    priceCurrency: currency,
    lowPrice: ldPrice(Math.min(...prices)),
    highPrice: ldPrice(Math.max(...prices)),
    offerCount: offers.length,
    offers,
  };
}

/**
 * SoftwareApplication JSON-LD (home and pricing pages); the description is
 * `siteSettings.seoDefaults`, the offers are the pricing page's plans.
 */
export async function softwareLd(settings: SiteSettingsDoc, locale: Locale) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "BusinessApplication",
    operatingSystem: "iOS, Android, Web",
    url: SITE_URL,
    description: stegaClean(settings.seoDefaults.softwareDescription),
    offers: await pricingOffers(locale),
  };
}

/** Home page: the web SoftwareApplication plus the MobileApplication (store listings once set). */
export async function homeLd(settings: SiteSettingsDoc, locale: Locale) {
  return [
    await softwareLd(settings, locale),
    mobileAppLd({
      name: SITE_NAME,
      description: stegaClean(settings.seoDefaults.softwareDescription),
      stores: [STORE_URLS.appStore, STORE_URLS.googlePlay],
    }),
  ];
}
