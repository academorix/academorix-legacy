/**
 * The footer's two legal lines, `footer.copyright` and `footer.legalNotice`, are served from code on
 * every page and in every language, never from the dataset (ACA-2113, ACA-2547).
 *
 * The company is its registered name, `COMPANY_FACTS.legalName` (`@academorix/domain`, built from the
 * one switch point `LEGAL_FORM`), and until the new licence is issued no surface prints a licence
 * number, an issuing authority or a registered address. The snapshot builds both lines from
 * `LEGAL_ENTITY.legalName` (`../../constants/marketing/content/docs/site.constant.ts`), the same way ACA-2173 serves the Organization's
 * `legalName`. A Sanity `siteSettings` document can still hold an older footer (another form of the
 * name, the former licence, its authority and address), and the dataset
 * otherwise wins over the snapshot, so the settings loader (`../../constants/marketing/content/index.ts`) always puts the
 * snapshot's lines, drafted into the page's language by its dictionary, over whatever the dataset
 * says: `withLegalFooter`. Editing these two fields in the Studio changes nothing on the site, the
 * footer, /about/facts and /llms.txt included. Dependency-free (tested through the real loader by
 * `scripts/__tests__/footer-company-facts.test.mjs`).
 */

/** The footer fields that are legal text: always the code's value, never the dataset's. */
export const LEGAL_FOOTER_FIELDS = ["copyright", "legalNotice"] as const;

/**
 * The two fields as the content schema types them (`FooterCopy`): `legalNotice` is optional there
 * (a dataset document may leave it out); the snapshot this copies from always carries both.
 */
type LegalFooter = { copyright: string; legalNotice?: string };

/**
 * `settings` with the footer's legal lines of `local` (the snapshot's settings drafted into the
 * page's language), whatever `settings` holds for them. Every other footer field is left as it is.
 */
export function withLegalFooter<S extends { footer: LegalFooter }>(
  settings: S,
  local: { footer: LegalFooter },
): S {
  const { copyright, legalNotice } = local.footer;
  return { ...settings, footer: { ...settings.footer, copyright, legalNotice } };
}
