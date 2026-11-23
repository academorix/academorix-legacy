# Company facts (single source for invoices, legal pages, decks and the brand kit)

The code source is `COMPANY_FACTS` in `packages/academorix/domain/src/company-facts.ts`
(`@academorix/domain`, also `@academorix/domain/company-facts`). The website and Studio read it
through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the fallback of `siteSettings.legalEntity`);
the backend, emails and PDFs import it from `@academorix/domain`. This page describes it for people;
when a fact changes, change the code source first, then this page.

Owner decision (23 Nov 2026, ACA-2113): the company is shown as "Figentra Technologies LLC" everywhere.
The licence is being converted. Until the new licence is issued, no surface prints a licence number,
an issuing authority or a registered address: `COMPANY_FACTS` holds them as `null`, and every surface
that would print them leaves the line out. The former free-zone licence details are not printed
anywhere next to the new name. The guard `apps/web/scripts/company-name.test.mjs` (and the Studio
seed's `--check`) fails on any other form of the name.

| Fact | Value |
|---|---|
| Legal name | **Figentra Technologies LLC** |
| Legal form | Limited Liability Company (LLC) |
| Licence number | Pending the new licence (not printed) |
| Issuing authority | Pending the new licence (not printed) |
| Registered address | Pending the new licence (not printed) |
| Arabic legal name | Pending the new licence (not printed) |
| Country | United Arab Emirates (AE) |
| Incorporated | 15 July 2026 |
| Licensed activities | Computer systems and software designing; software house; electronic equipment and devices systems and software designing |
| Manager | Qossai Abdullah Abdul Alqawasmi |
| Product brand | Academorix (a Figentra product) |
| Contact email | hello@academorix.com |
| Website | https://academorix.com |
| VAT / TRN | Not VAT-registered — invoices state "VAT is not currently charged" |
| Governing law for contracts | Set in each contract (the pilot agreement, ACA-2138; legal text v1.0.1) |

When the new licence is issued: set `licenceNumber`, `authority` and `address` in `COMPANY_FACTS`, add the
Arabic legal name here, and the surfaces that print the registration line show it.

Legal text v1.0 (`docs/legal/v1.0`) still names the former company until legal v1.0.1 (ACA-2138); that
text and the modules generated from it are the only allowlisted exception of the guard.

Not recorded here on purpose: bank account (IBAN) — add it from the company bank letter when invoices need it;
company phone — add when a business line exists. Licence and registration documents stay in the company's
own records (the owner's files), not in this repository.
