/** Dependency-free schema.org JSON-LD builders (unit-tested without Next or Sanity). */

const CONTEXT = "https://schema.org";

/** WebSite node. No `SearchAction`: the site has no search endpoint yet (add it with one). */
export function websiteLd(o: { name: string; url: string; inLanguage: string }) {
  return { "@context": CONTEXT, "@type": "WebSite", ...o };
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

/** Organization node; `sameAs` is left out when there are no social profiles. */
export function organizationLd(o: {
  name: string;
  url: string;
  logo: string;
  description: string;
  email: string;
  sameAs: string[];
}) {
  const { sameAs, ...rest } = o;
  return {
    "@context": CONTEXT,
    "@type": "Organization",
    ...rest,
    ...(sameAs.length ? { sameAs } : {}),
  };
}

/** Minor units → a schema.org decimal price: 2900 → "29", 50 → "0.50". */
export const ldPrice = (minor: number) => (minor / 100).toFixed(minor % 100 === 0 ? 0 : 2);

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
      monthly !== undefined ? { price: ldPrice(monthly) } : { minPrice: ldPrice(from!) };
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
    lowPrice: ldPrice(Math.min(...prices)),
    highPrice: ldPrice(Math.max(...prices)),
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
  };
}
