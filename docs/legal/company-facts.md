# Company facts (single source for invoices, legal pages, decks and the brand kit)

The code source is `COMPANY_FACTS` in `packages/academorix/domain/src/company-facts.ts`
(`@academorix/domain`, also `@academorix/domain/company-facts`). The website and Studio read it
through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the fallback of `siteSettings.legalEntity`);
the backend, emails and PDFs import it from `@academorix/domain`. This page describes it for people;
when a fact changes, change the code source first, then this page.

Owner decision (23 Nov 2026, ACA-2113): the company is shown as "Figentra Technologies LLC" everywhere.
The licence is being converted. Until the new licence is issued, no surface prints a licence number,
an issuing authority or a registered address: `COMPANY_FACTS` holds them as `null`, and every surface
that would print them leaves the line out. The former licence details are not printed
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

Legal text v1.0 (`docs/legal/v1.0`: Terms, Privacy and the DPA, English and Arabic) names
"Figentra Technologies LLC" and no licence detail since 25 Nov 2026 (ACA-2113; `CHANGES.md` section 11,
checked for ACA-2230). The pilot agreement (`docs/legal/pilot-agreement.md`, v1.7) does the same in its
header, parties clause and signature block. What still waits for legal v1.0.1 (ACA-2138) is the governing
law and courts, a legal choice for counsel: that text, the pilot agreement and the modules generated from
the legal text are the guard's emirate-only exception, never an exception for a form of the name.

Not recorded here on purpose: bank account (IBAN) — add it from the company bank letter when invoices need it;
company phone — add when a business line exists. Licence and registration documents stay in the company's
own records (the owner's files), not in this repository.

## Where academy data lives (`DATA_LOCATION`)

The same module holds `DATA_LOCATION`, the words for where academy data lives, in English, Arabic and
Russian (CTO ruling 28 Nov 2026, ACA-2543). Marketing never says anything about where data lives that
the legal texts do not; legal text v2.2 (owner-approved 27 Nov 2026) says:

| Form | English |
|---|---|
| Long (a sentence) | Academy data is stored in Qatar (Doha). |
| Consented processing | Some AI and video processing runs in the EU or the US, with consent. |
| Short (in a sentence) | in Qatar (Doha) |
| Label | Stored in Qatar (Doha) |
| Outside | outside Qatar |

Qatar is the only live data region; the UAE, Saudi Arabia, the EU, Kuwait, Bahrain, Oman and the US are
planned. The website's pages, menus and settings, their Arabic and Russian dictionaries, the Studio seed
and the academy websites build every such sentence from these words, and served copy never says
"hosting region" (the guard `apps/web/scripts/data-location-copy.test.mjs`). Legal text itself changes
only with a new approved legal version.
