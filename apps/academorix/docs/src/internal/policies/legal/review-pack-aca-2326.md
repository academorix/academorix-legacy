# Legal review pack: the five documents on /legal (ACA-2326)

**Status, 27 November 2026:** the owner approved the legal documents (FIG-88, ACA-2326). The cookie policy, the delete-account page and the child safety standards no longer carry the Draft badge or the review notice, and the table below describes the site before that approval.

Prepared on 27 November 2026 for Qossai, on the CTO's ruling of 26 November 2026 (owner: "apply all
recommendations"). This is a working paper for one reader. It is not legal advice, sends nothing and
changes nothing on the site.

**What we ask:** for each document below, write one line on ACA-2326: **confirm** or **change: …**.
You can answer one document at a time. For the cookie policy and the delete-account page, also say
whether you confirm the Arabic text (see "How a confirmation lands" at the end).

**What "last legal read" means here.** No lawyer has read any of these documents yet. The owner
deferred legal review on 23 November 2026 and accepted that risk (`apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md`,
section 10). So "changes since the last read" below means:

- Terms, privacy policy and DPA: changes since the **owner approved v1.0 on 23 November 2026**
  (ACA-2108, commit `0b61b2cce9`).
- Cookie policy and delete-account page: changes since they were **first drafted for counsel**
  (cookie policy 29 September 2026, delete-account page 10 October 2026).

## Summary

| # | Document | Version and date | On the site today | Badge today |
|---|---|---|---|---|
| 1 | Terms of service | 1.0, effective 1 December 2026 | `/legal/terms` | none |
| 2 | Privacy policy | 1.0, effective 1 December 2026 | `/legal/privacy` | none |
| 3 | Data processing agreement | 1.0, effective 1 December 2026 | `/legal/dpa` | none |
| 4 | Cookie policy | draft of 29 September 2026, no version | `/legal/cookies` | Draft |
| 5 | Delete your account | draft of 10 October 2026, no version | `/legal/delete-account` | Draft |
| 6 | Child safety standards | draft of 26 November 2026, no version | `/legal/child-safety` | Draft |

The child safety standards (ACA-971) reached /legal on the same train as this pack and are not
reviewed in it; they have their own `LEGAL_CONFIRMED` entry and stay a draft until confirmed the
same way.

Terms, privacy and DPA lost their Draft badge on 23 November, when the owner approved v1.0. The
cookie policy and the delete-account page still open with "Pending legal review — English
prevails", carry the Draft badge and are not indexed. The /legal intro says: "The terms, privacy
policy and data processing agreement are version 1.0, effective 1 December 2026; a document marked
Draft is still awaiting legal review. If a translation differs from the English version, the
English version prevails."

## 1. Terms of service

- **Version and date:** 1.0, effective 1 December 2026. Approved by the owner in English and Arabic
  on 23 November 2026.
- **Text:** `apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md` and `terms.ar.md` (the site renders these files word for
  word). The full list of changes from the September draft is in `apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md`,
  section 3.
- **Changes since the owner's approval:**
  1. The company is "Figentra Technologies LLC, a limited liability company in the United Arab
     Emirates" everywhere, in place of "Figentra Technologies FZ-LLC … registered in Ras Al
     Khaimah". The RAKEZ licence number and registered address were removed from the Contact
     section (ACA-2113, 25 November; ACA-2230, 26 November).
  2. Nothing else changed.
- **Points to look at:**
  - The header still says "Version 1.0" although the company line changed after approval. Confirm
    1.0 stands, or ask for 1.0.1 with a change note.
  - §20 keeps "the laws of the United Arab Emirates as applied in the Emirate of Ras Al Khaimah"
    and "the courts of the Emirate of Ras Al Khaimah have exclusive jurisdiction". This was chosen
    for a RAKEZ free zone company. Check it still fits the company as it is now registered.
  - Liability caps in §16 (AED 10,000 floor, AED 50,000 for data-protection breaches), drafted to
    match pilot agreement v1.4. `CHANGES.md` §10 items 4 to 8 list the open legal questions.
- **Answer:** `Terms of service: confirm` or `Terms of service: change: …`

## 2. Privacy policy

- **Version and date:** 1.0, effective 1 December 2026. Approved by the owner in English and Arabic
  on 23 November 2026.
- **Text:** `apps/academorix/docs/src/internal/policies/legal/v1.0/privacy.en.md` and `privacy.ar.md`. Changes from the September draft:
  `CHANGES.md` section 4.
- **Changes since the owner's approval:**
  1. Company name, as for the terms (ACA-2113, ACA-2230).
  2. Three sub-processors added to §8 (ACA-2113, 25 November), to match the app store privacy
     answers: Google (Firebase Cloud Messaging, Android push), Apple (Apple Push Notification
     service) and Sentry (crash and error reports, no names, emails or academy records, hosted in
     the EU).
- **Points to look at:**
  - Hosting is Google Cloud in Doha, Qatar (me-central1) for now, with a planned move to AWS in the
    UAE and 14 days' notice. Whether this is a permitted transfer for UAE and Saudi academies,
    including children's and medical data, is `CHANGES.md` §10 items 1 and 2.
  - Academorix AI (Anthropic, Claude API) is processed in the United States when an academy turns it
    on, including for under-18s (owner decision of 25 November; DPIA ACA-2253).
  - Advertising measurement (Meta and Google, hashed email, only after an Advertising yes) against
    "We do not sell personal data": `CHANGES.md` §10 item 10.
  - "We have not appointed a data protection officer." A held line for the appointment is in
    `apps/academorix/docs/src/internal/policies/legal/drafts/dpo-appointment-aca-2014.md` (ACA-2014, waits for FIG-84).
- **Answer:** `Privacy policy: confirm` or `Privacy policy: change: …`

## 3. Data processing agreement

- **Version and date:** 1.0, effective 1 December 2026. Approved by the owner in English and Arabic
  on 23 November 2026.
- **Text:** `apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md` and `dpa.ar.md`. Changes from the September draft:
  `CHANGES.md` section 5.
- **Changes since the owner's approval:**
  1. Company name, as for the terms (ACA-2113, ACA-2230).
  2. The same three sub-processors added to Annex C: Google (FCM), Apple (APNs) and Sentry
     (ACA-2113, 25 November).
- **Points to look at:**
  - The 14-day notice before a hosting move or a new sub-processor, and the academy's right to
    object.
  - The 48-hour breach notice to the academy against its own duties to the UAE Data Office and to
    SDAIA: `CHANGES.md` §10 item 9.
  - Sub-processors with no stated processing location (Stripe, Resend, Twilio, Unifonic, Expo,
    Cloudflare, Footbar, Better Stack): `CHANGES.md` §10 item 16.
- **Answer:** `Data processing agreement: confirm` or `Data processing agreement: change: …`

## 4. Cookie policy

- **Version and date:** no version. Draft of 29 September 2026, "Last updated: 29 September 2026".
- **Text:** `apps/web/lib/marketing/content/docs/legal.ts` (`COOKIES_SOURCE`); Arabic in
  `apps/web/lib/marketing/content/ar/legal.ts`.
- **Changes since it was drafted:** the trusted-device sign-in cookie was added to the list
  (13 October, `2bb752afcc`), and the company is "Figentra Technologies LLC" (19 and 23 November).
  It was left out of the v1.0 rewrite on purpose (`CHANGES.md` section 1, "Out of scope").
- **Points to look at (we found these while preparing the pack; the text is unchanged):**
  - It says "We use no advertising cookies" and names three categories (Necessary, Analytics,
    Replay). The website now also asks for an **Advertising** yes and, after it, loads the Meta
    Pixel and Google Ads tags (`apps/web/lib/analytics.tsx`; privacy policy v1.0 §3 and §9 already
    say so). Suggested change: add a fourth category, "Advertising: off until you say yes", list
    the Meta and Google cookies it sets, and drop "We use no advertising cookies".
  - The contact is legal@academorix.com. Privacy policy v1.0 sends privacy requests to
    privacy@academorix.com. Suggested change: privacy@ for questions about this policy.
  - It has no version line. Suggested change: "Version 1.0 · Effective <date>" like the other
    three, once confirmed.
- **Answer:** `Cookie policy: confirm` or `Cookie policy: change: …`, and `Arabic: confirm` or
  `Arabic: change: …`

## 5. Delete your account

- **Version and date:** no version. Draft of 10 October 2026 (the account-deletion page the app
  stores require), "Last updated: 29 September 2026" in its review notice.
- **Text:** `apps/web/lib/marketing/content/docs/legal.ts` (`DELETE_ACCOUNT_SOURCE`); Arabic in
  `apps/web/lib/marketing/content/ar/legal.ts`. The facts come from
  `services/platform/identity/account-deletion.ts` and `account-erase-job.ts`.
- **Changes since it was drafted:** the company name only (19 and 23 November).
- **What it says:** delete in the app (Me → Settings → Delete account) or by email from the
  account's address; sign-in stops at once; account data is erased 30 days later; records the
  academy keeps (attendance, payments, messages, medical and safeguarding records) stay with the
  academy; invoices up to seven years, security logs up to 12 months, as in privacy policy v1.0.
- **Points to look at:**
  - Requests without the app go to legal@academorix.com. Privacy policy v1.0 sends rights
    requests to privacy@academorix.com. Suggested change: privacy@.
  - "Children's accounts": the guardian or the academy deletes a child's account; we pass a request
    to the academy. Check this matches the controller / processor split in the DPA.
- **Answer:** `Delete your account: confirm` or `Delete your account: change: …`, and
  `Arabic: confirm` or `Arabic: change: …`

## How a confirmation lands

The change is prepared in the code and stays off until you answer (ACA-2326):

- `apps/web/lib/marketing/content/docs/legal.ts` has one entry per draft document in
  `LEGAL_CONFIRMED` (cookie policy, delete-account page, child safety standards). Each is `null`
  today.
- When you confirm a document on ACA-2326, the build session sets its entry to the date of your
  comment and the languages whose translation you confirmed, for example
  `cookies: { on: "2026-12-02", translations: ["ar"] }`. One document at a time is fine.
- That one change removes the document's Draft badge on /legal, replaces its "Pending legal review"
  box with "If a translation differs from the English version, the English version prevails.",
  lets search engines index it, and shows it in each confirmed language. A language you have not
  confirmed shows the English text with "Translation pending. The English version prevails."
- When no document is left in draft, the /legal intro drops "a document marked Draft is still
  awaiting legal review" and reads: "The terms, privacy policy and data processing agreement are
  version 1.0, effective 1 December 2026. If a translation differs from the English version, the
  English version prevails." (English, Arabic and Russian are ready.)
- A "change: …" answer is made to the text first, then confirmed.
- Terms, privacy and DPA already have no badge. A "change: …" on one of them becomes a new version
  with its own change note in `apps/academorix/docs/src/internal/policies/legal/`.
