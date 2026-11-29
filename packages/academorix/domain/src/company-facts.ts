/**
 * The company behind Academorix: one source for every surface that names it (ACA-2113).
 *
 * The website and Studio read it through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the
 * fallback of `siteSettings.legalEntity`); the backend, emails and PDFs import it from
 * `@academorix/domain`. `docs/legal/company-facts.md` describes it for people.
 *
 * Owner decision (28 Nov 2026, ACA-2547; logged on FIG-88): the legal name is the registered one,
 * "Figentra Technologies FZ-LLC" (the trade licence and the certificate of incorporation). It is
 * built from `LEGAL_FORM`, the one switch point, so every surface that names the company changes
 * with a one-line edit. Until the new licence is issued the licence number, the issuing authority
 * and the registered address stay `null`: a surface that would print them leaves the line out
 * (`companyRegistration` answers `null`), never a placeholder. Fill them in here, once, when the
 * new licence is issued.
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

/** The company's name without its legal form (a proper noun, the same in every language). */
export const COMPANY_NAME_STEM = "Figentra Technologies";

/**
 * The legal form on the registered name, the one switch point.
 * LLC conversion pending (ACA-2113); switch when the new licence is issued.
 */
export const LEGAL_FORM = "FZ-LLC";

/** The registered legal name: "Figentra Technologies FZ-LLC". */
export const LEGAL_NAME = `${COMPANY_NAME_STEM} ${LEGAL_FORM}`;

export const COMPANY_FACTS: CompanyFacts = Object.freeze({
  legalName: LEGAL_NAME,
  licenceNumber: null,
  authority: null,
  address: null,
  countryCode: "AE",
});

/**
 * The address the legal texts give for legal and privacy requests (Legal Framework v2.2; the legal
 * pages read it here, never as a literal). It stays the legal mailbox: the dedicated privacy@
 * mailbox belongs to the owner and is not activated, and is substituted here only once the owner
 * has activated and tested it.
 */
export const LEGAL_CONTACT_EMAIL = "legal@academorix.com";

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

/** The legal name (`LEGAL_NAME`), followed by its registration details when they are known. */
export function companyLine(facts: CompanyFacts = COMPANY_FACTS): string {
  const registration = companyRegistration(facts);
  return registration ? `${facts.legalName}, ${registration}` : facts.legalName;
}
