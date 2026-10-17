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
