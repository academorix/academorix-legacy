# Company facts (single source for invoices, legal pages, decks and the brand kit)

The code source is `COMPANY_FACTS` in `packages/academorix/domain/src/company-facts.ts`
(`@academorix/domain`, also `@academorix/domain/company-facts`). The website and Studio read it
through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the fallback of `siteSettings.legalEntity`);
the backend, emails and PDFs import it from `@academorix/domain`. This page describes it for people;
when a fact changes, change the code source first, then this page.

Owner decision (28 Nov 2026, ACA-2547 / ACA-2113, logged on FIG-88; it supersedes the 23 Nov 2026
name swap until the new licence is issued): the legal name everywhere is
**"Figentra Technologies FZ-LLC"**, the only registered entity. An "LLC" company does not exist yet,
so no surface names one.
The legal form comes from one constant, `LEGAL_FORM` in `company-facts.ts`:

> LLC conversion pending (ACA-2113); switch when the new licence is issued.

When the conversion is done the name changes there in one line (and in the guard's `COMPANY_NAME`).
No surface prints a licence number, an issuing authority or a registered address: `COMPANY_FACTS`
holds them as `null`, and every surface that would print them leaves the line out. The guard
`apps/web/scripts/company-name.test.mjs` (and the Studio seed's `--check`) fails on any other form of
the name, on the unregistered "LLC" form and on any licence detail.

**Source.** The legal name and form are as stated on the company's trade licence and its certificate
of incorporation (the owner's files). The licence number, the issuing authority and the registered
address are on those documents too; they are kept out of the repository and out of every served
page, email and file.

| Fact | Value |
|---|---|
| Legal name | **Figentra Technologies FZ-LLC** (trade licence; certificate of incorporation) |
| Legal form | "FZ-LLC" (`LEGAL_FORM`; LLC conversion pending, ACA-2113) |
| Licence number | On the trade licence (not printed) |
| Issuing authority | On the trade licence (not printed) |
| Registered address | On the trade licence (not printed) |
| Arabic legal name | Not printed: every language shows the legal name in Latin letters |
| Country | United Arab Emirates (AE) |
| Incorporated | 15 July 2026 |
| Licensed activities | Computer systems and software designing; software house; electronic equipment and devices systems and software designing |
| Manager | Qossai Abdullah Abdul Alqawasmi |
| Product brand | Academorix (a Figentra product) |
| Contact email | hello@academorix.com |
| Website | https://academorix.com |
| VAT / TRN | Not VAT-registered — invoices state "VAT is not currently charged" |
| Governing law for contracts | Set in each contract (the pilot agreement, ACA-2138; a later legal version) |

When the new licence is issued: change `LEGAL_FORM`, set `licenceNumber`, `authority` and `address` in
`COMPANY_FACTS` if they are to be printed, add the Arabic legal name here, and the surfaces that print
the registration line show it.

Legal text v1.0.1 (`docs/legal/v1.0.1`: Terms, Privacy and the DPA, English and Arabic), the version
the site serves, names "Figentra Technologies FZ-LLC" and no licence detail (ACA-2547; its `CHANGES.md`:
only the registered name is corrected, a non-material correction with no forced re-acceptance). The
frozen v1.0 (`docs/legal/v1.0`, what production served and academies accepted; the licence details left
it on 25 Nov 2026, its `CHANGES.md` section 11) is never edited. The pilot agreement (`docs/legal/pilot-agreement.md`, v1.7) does the same in its
header, parties clause and signature block. What still waits for a later legal version (ACA-2138) is the governing
law and courts, a legal choice for counsel: that text, the pilot agreement and the modules generated from
the legal text are the guard's emirate-only exception, never an exception for a form of the name.

Not recorded here on purpose: bank account (IBAN) — add it from the company bank letter when invoices need it;
company phone — add when a business line exists. Licence and registration documents stay in the company's
own records (the owner's files), not in this repository.
