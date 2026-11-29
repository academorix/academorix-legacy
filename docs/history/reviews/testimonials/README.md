# Real testimonials and logos: the pack to review (ACA-124, row 9.11)

**Draft for counsel review. Not legal advice.**

| | |
| --- | --- |
| Who reviews it | 1. Counsel (UAE): the consent form, before first use. 2. A native Arabic reviewer: the Arabic form and messages. 3. The owner: the request message, the checklist, and the "TO CONFIRM (owner)" lines. 4. Each real pilot academy: they sign the form. |
| What we need back | Counsel: edits or "OK to use", plus answers to each "TO CONFIRM (counsel)" line. Arabic reviewer: the OK/Fix column of `arabic-review.csv` filled in. Owner: "OK" on the message and the checklist, and answers to each "TO CONFIRM (owner)" line. |
| By when | TO SET |
| Linear | ACA-124 |

Until a signed consent form exists for an academy, every case study stays labelled "Illustrative" and nothing is
published as real.

## What is in the pack

| File | What it is | Reviewer |
| --- | --- | --- |
| [`docs/policies/legal/testimonial-consent.en.md`](../../../policies/legal/testimonial-consent.en.md) | One-page consent form: what is quoted, where it appears, how to withdraw, no child names or photos | Counsel, owner |
| [`docs/policies/legal/testimonial-consent.ar.md`](../../../policies/legal/testimonial-consent.ar.md) | The same form in Arabic, block for block | Counsel, native Arabic reviewer |
| [`request-message.md`](request-message.md) | WhatsApp and email request, English and Arabic, with three guiding questions | Owner, native Arabic reviewer |
| [`publishing-checklist.md`](publishing-checklist.md) | The gate before any quote or logo goes live, matched to what the Studio and landing code do today | Owner |
| [`arabic-review.csv`](arabic-review.csv) | Review sheet: key, English, current Arabic, context, glossary hint, OK/Fix | Native Arabic reviewer |
| [`make.mjs`](make.mjs) | Rebuilds the sheet from the files above: `node docs/history/reviews/testimonials/make.mjs` (`--check` to verify) | — |

## What the pack is built on (facts from the repository)

- **Pilot Agreement clause 7** (`docs/policies/legal/pilot-agreement.md`, v1.7): 7.1 logo and name are an opt-in tick box,
  the academy is called a "Founding Academy" and never a paying customer, withdrawal stops future use and printed
  material is not recalled; 7.2 quotes and case studies need written approval of the final text; 7.3 no photo of a
  child without the guardian's written consent for that use. The form follows these rules and adds the details
  clause 7 leaves open (which uses, which places, how fast we remove).
- **The landing's guards** (see the checklist, section B): logos need `permissionConfirmed` and the strip is off by
  `LOGO_STRIP_AT_LAUNCH = false`; an illustrative case study can never be published; the three seeded case studies
  are made up.
- **Sales rules** (`docs/product/sales/README.md`, `docs/product/sales/case-study-template.md`): figures carry a source and a date;
  quotes are at most two sentences and approved by the person quoted.
- **Contacts**: `hello@academorix.com` (team inbox, published on the landing) and `privacy@academorix.com`
  (privacy policy v1.0). Company name "Figentra Technologies FZ-LLC" (`docs/policies/legal/company-facts.md`); no licence
  number is printed until the new licence is issued.

## Open questions (all repeated where they apply)

| # | Question | For |
| --- | --- | --- |
| 1 | Should the permission have a fixed end (for example 24 months) with a renewal request? | Counsel |
| 2 | Removal time after a withdrawal: is 10 working days right? | Counsel, owner |
| 3 | How long we keep the signed form after the material is removed: is 2 years right? | Counsel |
| 4 | For a Founding Academy, does "the narrower permission applies" fit clause 7.2? | Counsel |
| 5 | Is it true that no benefit is given for a testimonial? If not, what must the page say? | Owner, then counsel |
| 6 | Where are signed forms kept, and who can open them? (Not in this repository.) | Owner |
| 7 | Open a code issue to add a consent flag to the `testimonials` section (checklist, section C)? | Owner |
| 8 | Is the Arabic form, once reviewed, an equal text or a translation for information only? | Counsel |

## Not done here, on purpose

- Nothing is sent to any academy. The owner, or the person he names, sends the request after counsel's OK.
- No code is changed. The consent-flag gap is listed for its own issue.
- No real name, academy or quote is written into this repository.
