/**
 * The company behind Academorix: one source for every surface that names it (ACA-2113).
 *
 * The website and Studio read it through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the
 * fallback of `siteSettings.legalEntity`); the backend, emails and PDFs import it from
 * `@academorix/domain`. `docs/legal/company-facts.md` describes it for people.
 *
 * Owner decision (23 Nov 2026, ACA-2113): the company is shown as "Figentra Technologies LLC". The
 * licence is being converted, so until the new licence is issued the licence number, the issuing
 * authority and the registered address are `null`: a surface that would print them leaves the
 * line out (`companyRegistration` answers `null`), never a placeholder and never the former
 * free-zone details. Fill them in here, once, when the new licence is issued.
 */

/** The registered address as the licence states it. */
export interface CompanyAddress {
  /** Street, building and unit, one line. */
  streetAddress: string;
  /** City or emirate of the seat. */
  addressLocality: string;
}

export interface CompanyFacts {
  /** The registered legal name, the same in every language (a proper noun). */
  readonly legalName: string;
  /** The trade licence number; `null` until the licence is issued. */
  readonly licenceNumber: string | null;
  /** The authority that issued the licence; `null` until the licence is issued. */
  readonly authority: string | null;
  /** The registered address; `null` until the licence is issued. */
  readonly address: CompanyAddress | null;
  /** ISO 3166-1 alpha-2 code of the country the company is in. */
  readonly countryCode: "AE";
}

export const COMPANY_FACTS: CompanyFacts = Object.freeze({
  legalName: "Figentra Technologies LLC",
  licenceNumber: null,
  authority: null,
  address: null,
  countryCode: "AE",
});

/**
 * The registration details after the company's name ("licence 123, issued by …, <address>"), or
 * `null` while none is known: the caller then prints the name alone. Only facts that hold text are
 * used; nothing is guessed.
 */
export function companyRegistration(facts: CompanyFacts = COMPANY_FACTS): string | null {
  const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  const licence = text(facts.licenceNumber);
  const authority = text(facts.authority);
  const address = facts.address
    ? [text(facts.address.streetAddress), text(facts.address.addressLocality)]
        .filter(Boolean)
        .join(", ")
    : "";
  const parts = [
    licence ? `licence ${licence}` : null,
    authority ? `issued by ${authority}` : null,
    address || null,
  ].filter((p): p is string => p !== null);
  return parts.length ? parts.join(", ") : null;
}

/** "Figentra Technologies LLC", followed by its registration details when they are known. */
export function companyLine(facts: CompanyFacts = COMPANY_FACTS): string {
  const registration = companyRegistration(facts);
  return registration ? `${facts.legalName}, ${registration}` : facts.legalName;
}
