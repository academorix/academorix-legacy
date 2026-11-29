# Publishing checklist: quotes, logos and case studies on the landing

| | |
| --- | --- |
| Who reviews it | The owner. Counsel only for the line marked "counsel". |
| What we need back | "OK" to use this list as the gate, or edits. A yes or no on the code gap in section C. |
| By when | TO SET |
| Linear | ACA-124 (row 9.11) |

Rule: **nothing about a real academy goes live without a signed consent form on file and the exact approved text.**
Until then every case study stays labelled "Illustrative", and nothing is published as real.

## A. Before anything is entered in the Studio

- [ ] The signed consent form ([EN](../../../policies/legal/testimonial-consent.en.md) / [AR](../../../policies/legal/testimonial-consent.ar.md))
      is on file in the company's records. Not in this repository: it holds personal data.
      TO CONFIRM (owner): where signed forms are kept, and who can open them.
- [ ] The approved text is saved word for word with the date of approval and who approved it.
- [ ] Each use matches a ticked box: quote, name and role, academy name, logo, photo; and each place: website,
      sales materials, social media, emails, press.
- [ ] The person quoted is 18 or over.
- [ ] No child's name, photo, video, voice, age group or squad name appears anywhere, including in the logo file's
      name and the image's alt text.
- [ ] A Founding Academy is called a "Founding Academy", never a paying customer (Pilot Agreement clause 7.1).
- [ ] Every figure has a source and a measurement date, or it is not shown (`docs/product/sales/README.md`).
- [ ] No payment or benefit was given for the quote. If one was, counsel decides what the page must say (counsel).

## B. In the Studio and on the landing (what the code does today)

| What | Where in code | What happens today | What the editor does |
| --- | --- | --- | --- |
| Logo strip ("Academies on Academorix") | `trustLogos` in `apps/studio/schemaTypes/sections/home.ts`; render in `apps/web/components/land/sections/home/bands.tsx` | A logo renders only with an image **and** "Permission confirmed" ticked. The whole strip is also off by a code switch, `LOGO_STRIP_AT_LAUNCH = false` (owner decision, 15 Nov: no customer logo strip at launch). | Tick "Permission confirmed" only with section 3 "logo" and section 4 "website" ticked on the signed form. Turning the strip on is a code change and an owner decision. |
| Quotes (`testimonials` section) | `apps/studio/schemaTypes/sections/core.ts`; render `Testimonials` in `apps/web/components/land/sections/core.tsx` | Renders every item it has. The only guard is the field help text: "Placeholder quotes must say so in name/role; real quotes need written permission." | Enter a real quote only after section A is complete. Name and role exactly as written in section 2 of the form. |
| Case studies (library) | `apps/studio/schemaTypes/documents/library.ts` | A document with `illustrative: true` can never be set to `published` ("An illustrative story can never be published."). The landing lists only published case studies. The three seeded drafts (`apps/studio/scripts/case-study-drafts.ts`) are made-up academies. | Never edit an illustrative draft into a real story. Create a new case study with `illustrative` off, fill it from `docs/product/sales/case-study-template.md`, and publish only after the academy's written sign-off. |
| Stats with figures | `stats` in `apps/studio/schemaTypes/sections/core.ts` | The honesty `note` is required. | Real figures: source and date in the note. Otherwise keep "Illustrative example — not a measured result." |
| Company page portraits | `apps/studio/schemaTypes/sections/land/company.ts` | "Only once the person agreed. Never a sample academy's person." | Same rule as a quote photo. |

## C. Code gap found while preparing this (not fixed here)

The `testimonials` section has no consent flag. The `trustLogos` section has one (`permissionConfirmed`), so a logo
cannot render by mistake, but a quote can. Recommendation: add a required `permissionConfirmed` boolean (and an
optional `consentRef`, the date of the signed form, never a name) to each testimonial item, and render only
confirmed items, the same way `TrustLogos` filters logos. This is a code change for a separate issue.
TO CONFIRM (owner): yes or no to opening that issue.

## D. After publishing

- [ ] Note in the company's records: what was published, where, and on which date.
- [ ] On a withdrawal: remove from the Studio (untick "Permission confirmed", delete the quote, unpublish the case
      study) and from social media and digital sales materials within the period in the form (section 8).
      Do not reprint printed material.
- [ ] Keep the signed form and the approved text for the period in the form (section 9), then delete them.
