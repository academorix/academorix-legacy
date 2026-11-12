import { MARKET_CURRENCY } from "@academorix/domain";
import type { Metadata, Viewport } from "next";
import { stegaClean } from "next-sanity";

import { LOCALE_META, LOCALES, localePath, type Locale } from "@/lib/i18n/locale";
import { urlFor } from "@/lib/sanity/image";

import type {
  AnyDoc,
  LibraryDoc,
  PricingPlansSection,
  SanityImageRef,
  Seo,
  SiteSettingsDoc,
} from "./content";
import { getLibraryEntry, getPage, getSiteSettings, pathOf } from "./content";
import { docIndexing, indexableLocales, type IndexDoc } from "./indexing";
import {
  countriesOfCurrencies,
  mobileAppLd,
  offersLd,
  organizationId,
  organizationLd as orgLd,
  softwareAppLd,
} from "./ld";
import { defineShareMeta } from "./share-meta";
import {
  INDEXABLE,
  LEGAL_ENTITY,
  PARENT_COMPANY_PROFILES,
  SITE_NAME,
  SITE_URL,
  SOCIAL_PROFILES,
  STORE_URLS,
  absoluteUrl,
} from "./site";
import { verificationMeta } from "./verification";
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

/**
 * `hreflang` alternates for a base (English) path: every locale the page is indexable in
 * (default: all) plus `x-default`.
 */
export function languageAlternates(
  path: string,
  locales: readonly Locale[] = LOCALES,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of locales) out[LOCALE_META[l].htmlLang] = absoluteUrl(localePath(path, l));
  out["x-default"] = absoluteUrl(path);
  return out;
}

/** The locales a content document is indexable in (its own page in each locale, read once). */
export async function docLocales(doc: AnyDoc): Promise<Locale[]> {
  const docs = await Promise.all(LOCALES.map((l) => getPage(doc._type, doc.slug, l)));
  return indexableLocales(Object.fromEntries(LOCALES.map((l, i) => [l, docs[i]])), LOCALES);
}

/** The locales a resource-library document is indexable in. */
export async function libraryLocales(doc: LibraryDoc): Promise<Locale[]> {
  const docs = await Promise.all(LOCALES.map((l) => getLibraryEntry(doc._type, doc.slug, l)));
  return indexableLocales(Object.fromEntries(LOCALES.map((l, i) => [l, docs[i]])), LOCALES);
}

const APP_STORE_ID = "6818081943";

/** Site-wide defaults for one locale's root layout; each page's own SEO overrides them. */
export async function siteMetadata(locale: Locale): Promise<Metadata> {
  const settings = await getSiteSettings(locale);
  const image = shareImage(settings.ogImage);
  // Literal `process.env.NEXT_PUBLIC_*` reads: Next inlines them at build time.
  const verification = verificationMeta({
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    bing: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION,
  });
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
    // Search Console / Bing Webmaster ownership tags (audit L10); nothing when unset.
    ...(verification ? { verification } : {}),
    ...(INDEXABLE ? {} : { robots: { index: false, follow: false } }),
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
export async function docMetadata(
  doc: AnyDoc,
  opts?: { absoluteTitle?: boolean; locale?: Locale },
): Promise<Metadata> {
  return pathMetadata(pathOf(doc), doc.seo, {
    ...opts,
    doc,
    alternateLocales: await docLocales(doc),
  });
}

/**
 * Metadata for any page served at `base` (an English path) with its own SEO fields. With `doc`,
 * the indexing rules of `./indexing` apply: a page standing in English and a translated legal
 * document are `noindex`.
 */
export function pathMetadata(
  base: string,
  seo: Seo,
  opts?: {
    absoluteTitle?: boolean;
    locale?: Locale;
    type?: "website" | "article";
    doc?: IndexDoc;
    /** The locales the page is indexable in (hreflang); default: every locale. */
    alternateLocales?: readonly Locale[];
  },
): Metadata {
  const locale = opts?.locale ?? "en";
  const title = stegaClean(seo.title);
  const indexing = opts?.doc
    ? docIndexing(opts.doc, locale)
    : { noIndex: !!seo.noIndex, canonicalLocale: locale };
  return {
    title: opts?.absoluteTitle ? { absolute: title } : title,
    ...defineShareMeta({
      path: base,
      locale,
      title,
      description: stegaClean(seo.description),
      image: shareImage(seo.ogImage),
      type: opts?.type,
      // A noindex page names no language versions of itself.
      alternates: !indexing.noIndex,
      alternateLocales: opts?.alternateLocales,
      canonicalLocale: indexing.canonicalLocale,
    }),
    robots: !INDEXABLE
      ? { index: false, follow: false }
      : indexing.noIndex
        ? { index: false, follow: true }
        : undefined,
  };
}

/**
 * Organization JSON-LD (audit L13): one node with a stable `@id`, the registered company and its
 * seat, `areaServed` (`pricingCountries`: the countries the pricing page names, no more), and
 * `sameAs` only from confirmed profiles: `SOCIAL_PROFILES` plus `siteSettings.social` (none: no
 * `sameAs`). The company is also its `parentOrganization`, with the company's own pages. The description is `siteSettings.seoDefaults`.
 */
export function organizationLd(settings: SiteSettingsDoc, areaServed: readonly string[] = []) {
  return orgLd({
    id: organizationId(SITE_URL),
    name: SITE_NAME,
    legalName: LEGAL_ENTITY.legalName,
    url: SITE_URL,
    logo: absoluteUrl("/brand/wordmark.light.svg"),
    description: stegaClean(settings.seoDefaults.organizationDescription),
    email: settings.contact.email,
    address: {
      addressLocality: LEGAL_ENTITY.addressLocality,
      addressCountry: LEGAL_ENTITY.addressCountry,
    },
    areaServed,
    sameAs: [
      ...new Set([...SOCIAL_PROFILES, ...(settings.social ?? []).map((s) => stegaClean(s.url))]),
    ],
    // "Academorix is a brand of Figentra Technologies FZ-LLC": the company is the parent node,
    // and its own pages (LinkedIn, Meta) belong to it, not to the brand's `sameAs`.
    parent: { name: LEGAL_ENTITY.legalName, sameAs: PARENT_COMPANY_PROFILES },
  });
}

/**
 * The countries the pricing page names, as ISO codes: each priced region's currency is the
 * currency of one price-book market (AED → AE). A region that is not one country ("Other
 * regions", USD) adds nothing, so the Organization's `areaServed` never says more than the site.
 */
export async function pricingCountries(): Promise<string[]> {
  const pricing = await getPage("page", "pricing", "en");
  const section = pricing?.sections.find(
    (s): s is PricingPlansSection => s._type === "pricingPlans",
  );
  return countriesOfCurrencies(
    (section?.regions ?? []).map((r) => r.currency),
    MARKET_CURRENCY,
  );
}

/**
 * Currency of the JSON-LD offers: the locale's default display currency (the footer picker's
 * default in `components/marketing/preferences/currency.ts` — USD on English pages, AED on /ar).
 */
const LD_CURRENCY: Record<Locale, "USD" | "AED"> = { en: "USD", ar: "AED", ru: "USD" };

/** The pricing page's plans as schema.org offers, in the locale's default currency, per month. */
export async function pricingOffers(locale: Locale) {
  const pricing = await getPage("page", "pricing", locale);
  const section = pricing?.sections.find(
    (s): s is PricingPlansSection => s._type === "pricingPlans",
  );
  const plans = (section?.plans ?? []).map((p) => ({ ...p, name: stegaClean(p.name) }));
  return offersLd(plans, LD_CURRENCY[locale], absoluteUrl(localePath("/pricing", locale)));
}

/**
 * SoftwareApplication JSON-LD (home and pricing pages); the description is
 * `siteSettings.seoDefaults`, the offers are the pricing page's plans.
 */
export async function softwareLd(settings: SiteSettingsDoc, locale: Locale) {
  return softwareAppLd({
    name: SITE_NAME,
    url: SITE_URL,
    description: stegaClean(settings.seoDefaults.softwareDescription),
    offers: await pricingOffers(locale),
    publisherId: organizationId(SITE_URL),
  });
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
