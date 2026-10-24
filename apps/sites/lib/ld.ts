import type { SiteContactSection, SiteDocument, SiteLocale, SiteText } from "@academorix/domain";

/*
 * schema.org JSON-LD for an academy site (row 11.4): one SportsOrganization node from the
 * academy's name, logo and the first contact section. Type-only imports, so
 * scripts/site-ld.test.mjs loads this file directly. Only published, public site content.
 */

const text = (t: SiteText | undefined, locale: SiteLocale, fallback: SiteLocale): string =>
  t?.[locale]?.trim() || t?.[fallback]?.trim() || ""; // = siteText, without the domain import

export function academyLd(o: {
  name: string;
  /** Already checked https (`httpsUrl`). */
  logo: string | null;
  url: string;
  site: SiteDocument;
  locale: SiteLocale;
}) {
  const fallback = o.site.defaultLocale;
  const contact = o.site.pages
    .flatMap((p) => p.sections)
    .find((s): s is SiteContactSection => s.kind === "contact");
  const description = text(o.site.seo.description, o.locale, fallback);
  const address = text(contact?.address, o.locale, fallback);
  return {
    "@context": "https://schema.org",
    "@type": "SportsOrganization",
    name: o.name,
    url: o.url,
    ...(o.logo ? { logo: o.logo } : {}),
    ...(description ? { description } : {}),
    ...(contact?.email ? { email: contact.email } : {}),
    ...(contact?.phone ? { telephone: contact.phone } : {}),
    ...(address ? { address } : {}),
  };
}

/** JSON for an inline ld+json script: `<` escaped so content can never close the tag. */
export const ldJson = (data: object): string => JSON.stringify(data).replace(/</g, "\\u003c");
