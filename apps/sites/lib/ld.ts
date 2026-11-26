import type {
  SiteContactSection,
  SiteDocument,
  SiteEventItem,
  SiteLocale,
  SiteText,
} from "@academorix/domain";

/*
 * schema.org JSON-LD for an academy site (row 11.4). Type-only imports, so
 * scripts/site-ld.test.mjs loads this file directly. Only published, public site content:
 *
 *   home page       SportsOrganization, plus a SportsActivityLocation (a LocalBusiness) when the
 *                   first contact section has a street address (with a map link, `hasMap`)
 *   other pages     BreadcrumbList from the home page to the page
 *   events section  one SportsEvent per upcoming session, camp or trial
 *
 * No WebSite / SearchAction: an academy site has no search endpoint (add it with one).
 */

const CONTEXT = "https://schema.org";

const text = (t: SiteText | undefined, locale: SiteLocale, fallback: SiteLocale): string =>
  t?.[locale]?.trim() || t?.[fallback]?.trim() || ""; // = siteText, without the domain import

const https = (u: unknown): u is string =>
  typeof u === "string" && /^https:\/\/[^\s<>"']+$/.test(u);

/** The organization node's id: one per site, the same in every language. */
export const organizationId = (origin: string): string => `${origin}/#organization`;

/** A PostalAddress, or null without a street address (the one part search engines require). */
function postalAddress(
  a: {
    address?: SiteText;
    city?: SiteText;
    region?: SiteText;
    postalCode?: string | null;
    country?: string | null;
  },
  locale: SiteLocale,
  fallback: SiteLocale,
) {
  const street = text(a.address, locale, fallback);
  if (!street) return null;
  const city = text(a.city, locale, fallback);
  const region = text(a.region, locale, fallback);
  return {
    "@type": "PostalAddress",
    streetAddress: street,
    ...(city ? { addressLocality: city } : {}),
    ...(region ? { addressRegion: region } : {}),
    ...(a.postalCode ? { postalCode: a.postalCode } : {}),
    ...(a.country ? { addressCountry: a.country } : {}),
  };
}

/**
 * A map search for a published address (street, city, region, postal code, country, in the
 * visited language), as the location's `hasMap` (SEO-T08). Built only from what the academy
 * published on its contact section; null without a street address. The Google Maps universal
 * search URL: it opens the maps app on a phone and the web map elsewhere.
 */
export function mapLink(address: ReturnType<typeof postalAddress>): string | null {
  if (!address) return null;
  const query = [
    address.streetAddress,
    address.addressLocality,
    address.addressRegion,
    address.postalCode,
    address.addressCountry,
  ]
    .filter((part): part is string => typeof part === "string" && !!part.trim())
    .join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * The academy as a SportsOrganization and, when it publishes a street address, the place it
 * trains at as a SportsActivityLocation (a LocalBusiness subtype). Details come from the first
 * contact section; anything the academy left out is left out here, never empty.
 */
export function academyLd(o: {
  name: string;
  /** Already checked https (`httpsUrl`). */
  logo: string | null;
  /** `https://<host>`, no trailing slash. */
  origin: string;
  /** The home page in the visited language. */
  url: string;
  site: SiteDocument;
  locale: SiteLocale;
}) {
  const fallback = o.site.defaultLocale;
  const contact = o.site.pages
    .flatMap((p) => p.sections)
    .find((s): s is SiteContactSection => s.kind === "contact");
  const description = text(o.site.seo.description, o.locale, fallback);
  const address = contact ? postalAddress(contact, o.locale, fallback) : null;
  const sameAs = (contact?.social ?? []).filter(https);
  const id = organizationId(o.origin);
  const locationId = `${o.origin}/#location`;
  const shared = {
    ...(contact?.email ? { email: contact.email } : {}),
    ...(contact?.phone ? { telephone: contact.phone } : {}),
    ...(address ? { address } : {}),
  };
  const organization = {
    "@context": CONTEXT,
    "@type": "SportsOrganization",
    "@id": id,
    name: o.name,
    url: o.url,
    ...(o.logo ? { logo: o.logo } : {}),
    ...(description ? { description } : {}),
    ...shared,
    ...(sameAs.length ? { sameAs } : {}),
    ...(address ? { location: { "@id": locationId } } : {}),
  };
  if (!address) return [organization];
  const map = mapLink(address);
  return [
    organization,
    {
      "@context": CONTEXT,
      "@type": "SportsActivityLocation",
      "@id": locationId,
      name: o.name,
      url: o.url,
      ...(o.logo ? { image: o.logo } : {}),
      ...shared,
      ...(map ? { hasMap: map } : {}),
      parentOrganization: { "@id": id },
    },
  ];
}

/** BreadcrumbList; `items` run from the home page to the current page, positions are 1-based. */
export function breadcrumbLd(items: { name: string; url: string }[]) {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * The trail to `path` for `breadcrumbLd`: the home page, every ancestor path that is a page of
 * the site, then the page itself. Empty for the home page (a one-step trail says nothing).
 */
export function pageTrail(o: {
  site: SiteDocument;
  path: string;
  locale: SiteLocale;
  /** Absolute URL of a site path in the visited language. */
  abs: (path: string) => string;
  /** The home crumb's name when the home page has no title in either language. */
  home: string;
}): { name: string; url: string }[] {
  if (o.path === "/") return [];
  const fallback = o.site.defaultLocale;
  const segments = o.path.split("/").filter(Boolean);
  const paths = ["/", ...segments.map((_, i) => `/${segments.slice(0, i + 1).join("/")}`)];
  return paths.flatMap((p) => {
    const page = o.site.pages.find((x) => x.path === p);
    if (!page) return [];
    const name = text(page.title, o.locale, fallback) || (p === "/" ? o.home : p);
    return [{ name, url: o.abs(p) }];
  });
}

/** Minor units per major unit as a power of ten (= currencyExponent in @academorix/domain). */
const exponent = (currency: string): number =>
  ["BHD", "KWD", "OMR", "JOD"].includes(currency) ? 3 : 2;

/** A decimal price string from integer minor units: 15000 AED → "150", 50 USD → "0.50". */
export function ldPrice(amountMinor: number, currency: string): string {
  const exp = exponent(currency);
  const unit = 10 ** exp;
  const whole = Math.trunc(amountMinor / unit);
  const rest = amountMinor % unit;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(exp, "0")}`;
}

/**
 * One SportsEvent per event (name, dates, status, place with a PostalAddress, the academy as
 * organizer, an Offer when the academy published a price). Times are the venue's local time, as
 * the academy wrote them. Nothing here names a person.
 */
export function eventsLd(o: {
  events: readonly SiteEventItem[];
  organizer: { name: string; origin: string; url: string };
  /** The page listing the events, in the visited language. */
  pageUrl: string;
  /** Absolute URL of a site path in the visited language. */
  abs: (path: string) => string;
  locale: SiteLocale;
  fallback: SiteLocale;
}) {
  return o.events.flatMap((e) => {
    const name = text(e.title, o.locale, o.fallback);
    const venue = text(e.venue, o.locale, o.fallback);
    const address = postalAddress(e, o.locale, o.fallback);
    // Incomplete in every language the site has: no node, rather than one search engines reject.
    if (!name || !venue || !address) return [];
    const description = text(e.description, o.locale, o.fallback);
    const booking = e.bookingUrl?.startsWith("/")
      ? o.abs(e.bookingUrl)
      : https(e.bookingUrl)
        ? e.bookingUrl
        : o.pageUrl;
    return [
      {
        "@context": CONTEXT,
        "@type": "SportsEvent",
        name,
        ...(description ? { description } : {}),
        startDate: e.startsAt,
        endDate: e.endsAt,
        eventStatus: `${CONTEXT}/${e.cancelled ? "EventCancelled" : "EventScheduled"}`,
        eventAttendanceMode: `${CONTEXT}/OfflineEventAttendanceMode`,
        location: { "@type": "Place", name: venue, address },
        organizer: {
          "@type": "SportsOrganization",
          "@id": organizationId(o.organizer.origin),
          name: o.organizer.name,
          url: o.organizer.url,
        },
        url: booking,
        ...(e.price
          ? {
              offers: {
                "@type": "Offer",
                url: booking,
                price: ldPrice(e.price.amountMinor, e.price.currency),
                priceCurrency: e.price.currency,
                availability: `${CONTEXT}/${e.cancelled ? "SoldOut" : "InStock"}`,
              },
            }
          : {}),
      },
    ];
  });
}

/** JSON for an inline ld+json script: `<` escaped so content can never close the tag. */
export const ldJson = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
