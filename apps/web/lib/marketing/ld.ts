/** Dependency-free schema.org JSON-LD builders (unit-tested without Next or Sanity). */

const CONTEXT = "https://schema.org";

/** The one Organization node's id: stable, the same on every page and in every locale. */
export const organizationId = (siteUrl: string): string => `${siteUrl}/#organization`;

/** The query parameter of the website's search page (`/search?q=`, components/land/routes/search-route.tsx). */
export const SEARCH_PARAM = "q";

/**
 * WebSite node. `publisherId` links it to the Organization node by `@id`. `searchUrl` (the search
 * page in the visited language, ACA-2482) adds the SearchAction: `<searchUrl>?q={search_term_string}`;
 * an address that is not https adds nothing.
 */
export function websiteLd(o: {
  name: string;
  url: string;
  inLanguage: string;
  publisherId?: string;
  searchUrl?: string;
}) {
  const { publisherId, searchUrl, ...rest } = o;
  return {
    "@context": CONTEXT,
    "@type": "WebSite",
    ...rest,
    ...(publisherId ? { publisher: { "@id": publisherId } } : {}),
    ...(searchUrl?.startsWith("https://")
      ? {
          potentialAction: {
            "@type": "SearchAction",
            target: {
              "@type": "EntryPoint",
              urlTemplate: `${searchUrl}?${SEARCH_PARAM}={search_term_string}`,
            },
            "query-input": "required name=search_term_string",
          },
        }
      : {}),
  };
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

/** The schema.org type of a page: the About and Contact pages are typed, every other page is a WebPage. */
export type WebPageKind = "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage";

/** `path` is the page's path without a locale prefix ("/about"); a trailing slash is ignored. */
export function webPageKind(path: string): WebPageKind {
  const p = path.replace(/\/+$/, "") || "/";
  if (p === "/about") return "AboutPage";
  if (p === "/contact") return "ContactPage";
  return "WebPage";
}

/**
 * The page's own node (SEO-T15): its type, address, name, language, the site it belongs to and its
 * publisher by `@id`. Nothing the page does not say: `description` is only passed when the page has one.
 */
export function webPageLd(o: {
  kind?: WebPageKind;
  name: string;
  description?: string;
  url: string;
  inLanguage: string;
  siteUrl: string;
  siteName: string;
  publisherId?: string;
}) {
  return {
    "@context": CONTEXT,
    "@type": o.kind ?? "WebPage",
    "@id": `${o.url}#webpage`,
    url: o.url,
    name: o.name,
    ...(o.description ? { description: o.description } : {}),
    inLanguage: o.inLanguage,
    isPartOf: { "@type": "WebSite", name: o.siteName, url: o.siteUrl },
    ...(o.publisherId ? { publisher: { "@id": o.publisherId } } : {}),
  };
}

/**
 * Article node of a blog post or help article (SEO-T15). The author is the person the entry names,
 * or the organisation when the entry names the site itself or nobody; `image` lists absolute https
 * addresses of the entry's share picture (omitted when there is none: never a guessed picture).
 */
export function articleLd(o: {
  headline: string;
  description?: string;
  url: string;
  inLanguage: string;
  datePublished: string;
  dateModified?: string;
  authorName?: string;
  image?: (string | undefined)[];
  publisherName: string;
  publisherId?: string;
}) {
  const images = (o.image ?? []).filter((u): u is string => !!u && u.startsWith("https://"));
  const author = o.authorName?.trim();
  const byPerson = !!author && author.toLowerCase() !== o.publisherName.toLowerCase();
  const organisation = o.publisherId
    ? { "@id": o.publisherId }
    : { "@type": "Organization", name: o.publisherName };
  return {
    "@context": CONTEXT,
    "@type": "Article",
    headline: o.headline,
    ...(o.description ? { description: o.description } : {}),
    inLanguage: o.inLanguage,
    datePublished: o.datePublished,
    dateModified: o.dateModified ?? o.datePublished,
    ...(images.length ? { image: images } : {}),
    // The organisation is the site's one Organization node, named by `@id` when it is known.
    author: byPerson ? { "@type": "Person", name: author } : organisation,
    publisher: organisation,
    mainEntityOfPage: o.url,
  };
}

/** MobileApplication node; `installUrl` is the first store listing that is an https URL. */
export function mobileAppLd(o: {
  name: string;
  description: string;
  stores: (string | undefined)[];
}) {
  const installUrl = o.stores.find((u) => !!u && u.startsWith("https://"));
  return {
    "@context": CONTEXT,
    "@type": "MobileApplication",
    name: o.name,
    description: o.description,
    operatingSystem: "iOS, Android",
    applicationCategory: "SportsApplication",
    ...(installUrl ? { installUrl } : {}),
  };
}

/** FAQPage from question/answer pairs (Google requires `name` and `acceptedAnswer.text`). */
export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": CONTEXT,
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };
}

/**
 * Organization node. Optional facts are left out when unknown, never guessed: `sameAs` without
 * a configured social profile, `areaServed` without a country, the address without a locality.
 * Only https profile URLs are kept.
 */
export function organizationLd(o: {
  name: string;
  url: string;
  logo: string;
  description: string;
  email: string;
  sameAs: string[];
  /** Stable node id (`organizationId`). */
  id?: string;
  /** The registered company behind the brand. */
  legalName?: string;
  address?: { addressLocality?: string; addressCountry: string };
  /** ISO 3166-1 alpha-2 countries the product is sold in. */
  areaServed?: readonly string[];
  /**
   * The company the brand belongs to, as `parentOrganization`. Its own pages (a company
   * LinkedIn page) are its `sameAs`, never the brand's: `sameAs` says "this page is about the
   * same thing as this node".
   */
  parent?: { name: string; sameAs?: readonly string[] };
}) {
  const { sameAs, id, legalName, address, areaServed, parent, ...rest } = o;
  const https = (u: string) => /^https:\/\/[^\s<>"']+$/.test(u);
  const profiles = sameAs.filter(https);
  const parentProfiles = (parent?.sameAs ?? []).filter(https);
  const countries = (areaServed ?? []).filter((c) => /^[A-Z]{2}$/.test(c));
  return {
    "@context": CONTEXT,
    "@type": "Organization",
    ...(id ? { "@id": id } : {}),
    ...rest,
    ...(legalName ? { legalName } : {}),
    ...(address ? { address: { "@type": "PostalAddress", ...address } } : {}),
    ...(countries.length ? { areaServed: countries } : {}),
    ...(profiles.length ? { sameAs: profiles } : {}),
    ...(parent
      ? {
          parentOrganization: {
            "@type": "Organization",
            ...(id ? { "@id": id.replace(/#organization$/, "#company") } : {}),
            name: parent.name,
            ...(parentProfiles.length ? { sameAs: parentProfiles } : {}),
          },
        }
      : {}),
  };
}

/**
 * The countries a list of priced currencies stands for: a currency that is the billing currency
 * of exactly one market country names that country; one shared by several (USD) names none.
 * `marketCurrency` is country → currency. Order follows `currencies`; no duplicates.
 */
export function countriesOfCurrencies(
  currencies: readonly string[],
  marketCurrency: Readonly<Record<string, string>>,
): string[] {
  const out: string[] = [];
  for (const currency of currencies) {
    const countries = Object.keys(marketCurrency).filter((c) => marketCurrency[c] === currency);
    if (countries.length === 1 && !out.includes(countries[0]!)) out.push(countries[0]!);
  }
  return out;
}

/**
 * Three-decimal currencies (1 BHD = 1000 fils). Mirrors `currencyExponent` in
 * `@academorix/domain` (this file stays dependency-free so it is tested without the workspace).
 */
const THREE_DECIMAL = new Set(["BHD", "KWD", "OMR", "JOD"]);

/**
 * Minor units → a schema.org decimal price in the currency's own exponent, with integer math:
 * 2900 AED → "29", 50 AED → "0.50", 29000 KWD → "29", 12500 BHD → "12.500".
 */
export const ldPrice = (minor: number, currency: string) => {
  const exp = THREE_DECIMAL.has(currency.toUpperCase()) ? 3 : 2;
  const unit = 10 ** exp;
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / unit);
  const frac = abs % unit;
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(frac).padStart(exp, "0")}`;
};

/** A plan as the offers need it: monthly and "from" prices in minor units, per currency. */
export interface LdPlan {
  name: string;
  monthly?: Partial<Record<string, number>> | null;
  fromPrice?: Partial<Record<string, number>> | null;
}

/**
 * One `Offer` per plan priced in `currency` (per month); a plan priced with the academy carries
 * its "from" price as `minPrice`. Several offers roll up into an `AggregateOffer`.
 */
export function offersLd(plans: LdPlan[], currency: string, url: string) {
  const offers = plans.flatMap((plan) => {
    const monthly = plan.monthly?.[currency];
    const from = plan.fromPrice?.[currency];
    if (monthly === undefined && from === undefined) return [];
    const price =
      monthly !== undefined
        ? { price: ldPrice(monthly, currency) }
        : { minPrice: ldPrice(from!, currency) };
    return [
      {
        "@type": "Offer",
        name: plan.name,
        url,
        priceCurrency: currency,
        ...(monthly !== undefined ? price : {}),
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          priceCurrency: currency,
          unitCode: "MON",
          ...price,
        },
      },
    ];
  });
  // A plan without a price in this currency must not turn the range into NaN.
  const prices = plans.flatMap((p) => {
    const m = p.monthly?.[currency];
    return m === undefined ? [] : [m];
  });
  if (!offers.length || !prices.length) return { "@type": "Offer", url, priceCurrency: currency };
  return {
    "@type": "AggregateOffer",
    url,
    priceCurrency: currency,
    lowPrice: ldPrice(Math.min(...prices), currency),
    highPrice: ldPrice(Math.max(...prices), currency),
    offerCount: offers.length,
    offers,
  };
}

/** SoftwareApplication node (the web product) with its plan offers. */
export function softwareAppLd(o: {
  name: string;
  url: string;
  description: string;
  offers: ReturnType<typeof offersLd>;
  /** The Organization node's `@id` (`organizationId`). */
  publisherId?: string;
}) {
  return {
    "@context": CONTEXT,
    "@type": "SoftwareApplication",
    name: o.name,
    applicationCategory: "BusinessApplication",
    operatingSystem: "iOS, Android, Web",
    url: o.url,
    description: o.description,
    offers: o.offers,
    ...(o.publisherId ? { publisher: { "@id": o.publisherId } } : {}),
  };
}
