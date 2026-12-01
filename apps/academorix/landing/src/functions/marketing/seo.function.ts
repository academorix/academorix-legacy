import { MARKET_CURRENCY } from "@academorix/domain";
import type { Metadata, Viewport } from "next";
import { stegaClean } from "next-sanity";

import {
  ASSET_LOCALES,
  LOCALE_META,
  LOCALES,
  PRERENDERED_LOCALES,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { urlFor } from "@/src/functions/sanity/image.function";

import type {
  AnyDoc,
  LibraryDoc,
  PricingPlansSection,
  SanityImageRef,
  Seo,
  SiteSettingsDoc,
} from "#constants/marketing/content/index";
import {
  getLibraryEntry,
  getPage,
  getSiteSettings,
  pathOf,
} from "#constants/marketing/content/index";
import { docIndexing, indexableLocales, type IndexDoc } from "./indexing.function";
import {
  countriesOfCurrencies,
  mobileAppLd,
  offersLd,
  organizationId,
  organizationLd as orgLd,
  softwareAppLd,
} from "./ld.function";
import { defineShareMeta } from "./share-meta.function";
import {
  INDEXABLE,
  PARENT_COMPANY_PROFILES,
  SITE_NAME,
  SITE_URL,
  SOCIAL_PROFILES,
  STORE_URLS,
  absoluteUrl,
  legalEntityOf,
} from "./site.function";
import { verificationMeta } from "./verification.function";
import { BRAND_GROUND, siteIcons } from "./web-app.function";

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

export { languageAlternates } from "./share-meta.function";

/**
 * The locales a content document is indexable in. English, Arabic and Russian are read (the
 * dataset may have its own document, or the English one stands in); every other language has the
 * page, translated from its dictionary, whenever the English page is indexable (the same rule as
 * a non-base legal document: `docIndexing`). The result follows the `LOCALES` order.
 */
export async function docLocales(doc: AnyDoc): Promise<Locale[]> {
  const own = PRERENDERED_LOCALES;
  const docs = await Promise.all(own.map((l) => getPage(doc._type, doc.slug, l)));
  const found = indexableLocales(
    Object.fromEntries(own.map((l, i) => [l, docs[i]])),
    own as readonly Locale[],
  );
  const en = docs[own.indexOf("en")];
  const dictionary = en
    ? ASSET_LOCALES.filter((l) => found.includes("en") && !docIndexing(en, l).noIndex)
    : [];
  return LOCALES.filter((l) => found.includes(l) || dictionary.includes(l));
}

/**
 * The locales a resource-library document is indexable in: the three whose documents exist. The
 * other languages stand in English for library documents (noindex), so hreflang names none.
 */
export async function libraryLocales(doc: LibraryDoc): Promise<Locale[]> {
  const own = PRERENDERED_LOCALES;
  const docs = await Promise.all(own.map((l) => getLibraryEntry(doc._type, doc.slug, l)));
  return indexableLocales(
    Object.fromEntries(own.map((l, i) => [l, docs[i]])),
    own as readonly Locale[],
  );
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
    // The manifest link is rendered by `RootShell` with `crossOrigin="use-credentials"` (metadata
    // can't set it), so a preview behind Cloudflare Access sends its cookie for the manifest too.
    // `null` also clears the link Next would add for `src/app/manifest.ts`: one link per page.
    manifest: null,
    applicationName: SITE_NAME,
    // Smart App Banner (backlog 11.6): iOS Safari offers to open/install the app; the numeric
    // App Store Connect Apple ID is public (apps/academorix/mobile/eas.json submit.production.ios.ascAppId).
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
  const entity = legalEntityOf({
    // The name is not passed on: `legalEntityOf` takes it from the company facts only (ACA-2173).
    addressLocality: stegaClean(settings.legalEntity?.addressLocality),
    addressCountry: stegaClean(settings.legalEntity?.addressCountry),
  });
  return orgLd({
    id: organizationId(SITE_URL),
    name: SITE_NAME,
    legalName: entity.legalName,
    url: SITE_URL,
    logo: absoluteUrl("/brand/wordmark.light.svg"),
    description: stegaClean(settings.seoDefaults.organizationDescription),
    email: settings.contact.email,
    // The city only while the registered address is known (ACA-2113: none until the new licence).
    address: {
      ...(entity.addressLocality ? { addressLocality: entity.addressLocality } : {}),
      addressCountry: entity.addressCountry,
    },
    areaServed,
    sameAs: [
      ...new Set([...SOCIAL_PROFILES, ...(settings.social ?? []).map((s) => stegaClean(s.url))]),
    ],
    // "Academorix is a brand of Figentra Technologies FZ-LLC": the company is the parent node,
    // and its own pages (LinkedIn, Meta) belong to it, not to the brand's `sameAs`.
    parent: { name: entity.legalName, sameAs: PARENT_COMPANY_PROFILES },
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
const LD_CURRENCY: Partial<Record<Locale, "USD" | "AED">> = { en: "USD", ar: "AED", ru: "USD" };

/** The pricing page's plans as schema.org offers, in the locale's default currency, per month. */
export async function pricingOffers(locale: Locale) {
  const pricing = await getPage("page", "pricing", locale);
  const section = pricing?.sections.find(
    (s): s is PricingPlansSection => s._type === "pricingPlans",
  );
  const plans = (section?.plans ?? []).map((p) => ({ ...p, name: stegaClean(p.name) }));
  return offersLd(plans, LD_CURRENCY[locale] ?? "USD", absoluteUrl(localePath("/pricing", locale)));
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
