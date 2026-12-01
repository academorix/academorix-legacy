# Company facts (single source for invoices, legal pages, decks and the brand kit)

The code source is `COMPANY_FACTS` in `packages/academorix/domain/src/company-facts.ts`
(`@academorix/domain`, also `@academorix/domain/company-facts`). The website and Studio read it
through `apps/web/lib/marketing/site.ts` (`LEGAL_ENTITY`, the fallback of `siteSettings.legalEntity`);
the backend, emails and PDFs import it from `@academorix/domain`. This page describes it for people;
when a fact changes, change the code source first, then this page.

Owner decision (28 Nov 2026, ACA-2547, logged on FIG-88; it supersedes the 23 Nov 2026 name swap of
ACA-2113): the legal name everywhere is **Figentra Technologies FZ-LLC**, the only registered entity, as
the company's trade licence and its certificate of incorporation state it. The licence and the
certificate stay in the owner's records; no licence number, issuing authority or registered address is
printed on any surface or in this repository.

LLC conversion pending (ACA-2113); switch when the new licence is issued. The name has one switch point,
`LEGAL_FORM` in `packages/academorix/domain/src/company-facts.ts` (`COMPANY_FACTS.legalName` is built from
it); the guard's `LEGAL_FORM` in `apps/web/scripts/company-name-rule.mjs` is pinned equal to it by
`company-name.test.mjs`, which then lists every dictionary entry and text that types the name. Until the
new licence is issued, the name with the plain LLC form names a company that does not
exist yet: the guard (and the Studio seed's `--check`) fails on it, and on any other form of the name, in
everything we serve. Dated records under `apps/academorix/docs/src/internal/` (outside `apps/academorix/docs/src/internal/policies/legal/`) may quote it as history.

`COMPANY_FACTS` holds the licence number, the issuing authority and the registered address as `null`,
and every surface that would print them leaves the line out.

| Fact | Value |
|---|---|
| Legal name | **Figentra Technologies FZ-LLC** (trade licence; certificate of incorporation) |
| Legal form | As in the legal name (`LEGAL_FORM`, a limited liability company); conversion to LLC pending (ACA-2113) |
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
| VAT / TRN | Not VAT-registered. Academorix prices exclude VAT; VAT is added where the law requires it (the VAT ruling, owner 29 Nov 2026, ACA-2812) |
| Governing law for contracts | Set in each contract (the pilot agreement, ACA-2138; a later legal version) |

When the new licence is issued: change `LEGAL_FORM` (and the guard's copy in
`apps/web/scripts/company-name-rule.mjs`), set `licenceNumber`, `authority` and `address` in
`COMPANY_FACTS` if they are to be printed, add the Arabic legal name here, and the surfaces that print
the registration line show it.

Legal text v1.0.1 (`apps/academorix/docs/src/internal/policies/legal/v1.0.1`: Terms, Privacy and the DPA, English and Arabic), the version
the site serves, names "Figentra Technologies FZ-LLC" and no licence detail (ACA-2547; its `CHANGES.md`:
only the registered name is corrected, a non-material correction with no forced re-acceptance). The
frozen v1.0 (`apps/academorix/docs/src/internal/policies/legal/v1.0`, what production served and academies accepted; the licence details left
it on 25 Nov 2026, its `CHANGES.md` section 11) is never edited. The pilot agreement (`apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md`, v1.7) does the same in its
header, parties clause and signature block. What still waits for a later legal version (ACA-2138) is the governing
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
