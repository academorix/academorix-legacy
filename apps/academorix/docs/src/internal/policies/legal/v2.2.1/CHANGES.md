# Academorix legal documents v2.2: how the public texts were taken from the approval record

The source is the private approval record of the Legal & Compliance Framework v2.2 (legal and technical
team approvals confirmed by management on 27 November 2026; pending release authorization; effective
date not set). See `README.md` in this folder: the record is private, kept in the private legal store
(not in the repository) and never served.

The nine public texts are the record's approved wording. Each `.en.md` holds, in order: the record's
title, `**Version 2.2**`, a summary (one sentence of the text itself, shown as the page's hero and
description), a contents list, then the record's sections, word for word. Record tables are written as
one list row per table row (`Label: value`; the cookie inventory as `Technology — Purpose. Lifetime`).
The record holds no Arabic or other translation, so these texts are English only.

What is NOT taken from the record:

- the internal records (Master Decision Register, Technical Implementation Checklist, Legal Compliance
  Checklist, Internal Provider Reconciliation Register, Data Retention Schedule, Data Breach Response
  Procedure, App Store Compliance Checklist, Legal Version Control Register), the review overview, the
  release-readiness and approval-workflow notes, and the sign-off and release-approval fields;
- each text's status line ("Version 2.2 | Legal & Technical Approval Confirmed by Management | Effective
  date: not set | Pending release authorization"): the site writes the version line itself from the
  server-side settings `legal.version` and `legal.effectiveDate` ("Version 2.2 · Not yet in effect" while
  the owner has not named the date);
- the provider reconciliation inventories (Privacy Policy section 7, DPA Annex C, Trust Center "Service
  providers") with their "Release gate" paragraphs: the record calls them a reconciliation inventory, not a
  verified list of active sub-processors, so each is replaced by the placeholder
  "[Service providers, their roles, purposes and processing locations: to be listed here before this
  version takes effect.]" (decision 3: providers are named directly in each document once verified);
- every sentence or note addressed to the release team rather than the reader, listed below.

No placeholder is left (the web test holds that none is). The courts of the governing-law clause
(Academy Terms 20) are the record's again, and the service-provider list (Privacy Policy 7, DPA Annex C, Trust Center) is filled from facts (see
"Follow-up changes" below).

## Every change against the record's wording


### Academy Terms of Service (`terms.en.md`, /legal/terms)

| Record | Public text | Why |
|---|---|---|
| The provider's registered name with the former licence number, issuing authority and registered address after it (as the record writes them). | Figentra Technologies FZ-LLC (Figentra), trading as Academorix, United Arab Emirates. | Company-name rule (ACA-2113, ACA-2547): the company is its registered name, Figentra Technologies FZ-LLC (the record's name stands); no licence number, authority or registered address is printed until the new licence is issued. |
| Counsel must confirm enforceability, scope and cap interaction before release. | (removed) | Internal note to counsel, not text for readers. |
| A 30-day ordinary notice period is retained from the existing terms, subject to confirmation. | A 30-day ordinary notice period is retained from the existing terms. | Drafting note (subject to confirmation), not text for readers. |
| The courts of the former company's emirate (named in the record). | Competent courts of [emirate to be confirmed] have jurisdiction for B2B disputes | Company-name rule (ACA-2113): the former company's emirate may appear only in legal text v1.0 (governing law, ACA-2138). Decision 24 (UAE law, RAK courts for B2B) stands; restoring the emirate here needs a CTO-approved EMIRATE_ONLY entry for docs/legal/v2.2/ and the generated module. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### End User Terms of Use (`end-user-terms.en.md`, /legal/end-user-terms, new route)

| Record | Public text | Why |
|---|---|---|
| The provider's registered name with the former licence number, issuing authority and registered address after it (as the record writes them). | Figentra Technologies FZ-LLC (Figentra), trading as Academorix, United Arab Emirates. | Company-name rule (ACA-2113, ACA-2547): the company is its registered name, Figentra Technologies FZ-LLC (the record's name stands); no licence number, authority or registered address is printed until the new licence is issued. |
| This proposed cap is subject to consumer-law review and does not restrict | This cap does not restrict | Drafting note (proposed, subject to consumer-law review), not text for readers. |
| imposed on consumers by this draft. | imposed on consumers by these Terms. | Drafting word: the published text is the Terms, not a draft. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Privacy Policy (`privacy.en.md`, /legal/privacy)

| Record | Public text | Why |
|---|---|---|
| The provider's registered name with the former licence number, issuing authority and registered address after it (as the record writes them). | Figentra Technologies FZ-LLC (Figentra), trading as Academorix, United Arab Emirates. | Company-name rule (ACA-2113, ACA-2547): the company is its registered name, Figentra Technologies FZ-LLC (the record's name stands); no licence number, authority or registered address is printed until the new licence is issued. |
| Payment credentials are handled by the payment provider; actual card-data access must be confirmed. | Payment credentials are handled by the payment provider. | Internal verification step, not text for readers. |
| The following draft inventory reconciles the published pages and proposed integrations; the release version will list each actual recipient and processing location directly here. | [Service providers, their roles, purposes and processing locations: to be listed here before this version takes effect.] | Drafting note about the reconciliation inventory (which stays out), replaced by a placeholder for the verified list (decision 3: providers named directly). |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |
| The designated contact and appointment status must be verified before release. | (removed) | Internal release check, not text for readers. |

### Data Processing Agreement (`dpa.en.md`, /legal/dpa)

| Record | Public text | Why |
|---|---|---|
| The provider's registered name with the former licence number, issuing authority and registered address after it (as the record writes them). | This DPA forms part of the Academy agreement with Figentra Technologies FZ-LLC (Figentra), trading as Academorix, United Arab Emirates. | Company-name rule (ACA-2113, ACA-2547): the company is its registered name, Figentra Technologies FZ-LLC (the record's name stands); no licence number, authority or registered address is printed until the new licence is issued. |
| The existing draft's 30-day change notice and reasonable data-protection objection process are retained provisionally, pending final management and legal confirmation. | The 30-day change notice and reasonable data-protection objection process are retained. | Drafting note (existing draft, provisional pending confirmation), not text for readers. |
| Release commitments require documented evidence: | (removed) | Internal framing and instruction (evidence first; do not publish unevidenced guarantees), not text for readers. The measures are kept as a list. |
| Do not publish specific architecture or guarantees not yet evidenced. | (removed) | Internal publication instruction, not text for readers. |
| Annex C — Named provider inventory (verification required) | Annex C — Sub-processors | Heading of the reconciliation inventory (which stays out). |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Cookie & Tracking Policy (`cookies.en.md`, /legal/cookies)

| Record | Public text | Why |
|---|---|---|
| 3. Technology inventory (verify names and lifetimes) | 3. Technology inventory | Internal verification note in a heading. |
| Until saved/discarded; verify safeguards | Until saved/discarded | Internal verification note in the table. |
| Verify isolation and removal in production | (removed) | Internal verification note in the table (the row keeps its technology and purpose). |
| Up to two years as currently stated; shorten where needed | Up to two years | Internal note in the table. |
| Up to one year as currently stated; confirm EU project and events | Up to one year | Internal verification note in the table. |
| Verify capture, location and retention | (removed) | Internal verification note in the table (the row keeps its technology and purpose). |
| Inventory and retention to be confirmed per SDK | (removed) | Internal verification note in the table (the row keeps its technology and purpose). |
| Sentry (error monitoring, status/location unverified), Expo (push, location unverified), Cloudflare (delivery/security, location unverified). | Sentry (error monitoring), Expo (push), Cloudflare (delivery/security). | Internal verification notes (status/location unverified), not text for readers. |
| The final inventory will identify actual enabled services, data categories, recipients, locations and storage durations in this policy. | (removed) | Drafting note about the final inventory, not text for readers. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Account Deletion Policy (`delete-account.en.md`, /legal/delete-account)

| Record | Public text | Why |
|---|---|---|
| In the app, use Me → Settings → Delete account (verify actual navigation). | In the app, use Me → Settings → Delete account. | Internal verification note. |
| A prominent functional web pathway must remain available. | (removed) | Internal product requirement, not text for readers. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Child Safety & Safeguarding Policy (`child-safety.en.md`, /legal/child-safety)

| Record | Public text | Why |
|---|---|---|
| Do not promise a fixed response time unless operationally verified. | (removed) | Internal instruction, not text for readers. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Responsible AI & Video Analytics Policy (`responsible-ai.en.md`, /legal/responsible-ai, new route)

| Record | Public text | Why |
|---|---|---|
| No provider claim of no-training is published without evidence. | (removed) | Internal publication instruction, not text for readers. |
| Roboflow remains an integration-stage candidate; locations, activation and retention are unverified. Each provider's final role, purpose, data categories, routing, onward transfers, retention and no-training terms must be confirmed and listed directly here before release. | (removed) | Unverified provider (integration-stage candidate) and an internal release instruction: no unverified provider facts are published. |
| The proposed dedicated privacy@academorix.com address must be activated and tested before it is substituted. | (removed) | Internal release note (activate and test the privacy@ mailbox first), not text for readers. |

### Trust Center (`trust.en.md`, /trust)

| Record | Public text | Why |
|---|---|---|
| This is a proposed public transparency page; only verified controls will be represented as operational. | (removed) | Drafting note (proposed page), not text for readers. |
| \| Future primary hosting \| UAE (planned; no committed date) \| Hosting notices and transfer safeguards follow applicable law and agreed terms. Restricted clinical records must not be processed in a noncompliant location; the existing data and feature scope require legal assessment before release. | Hosting notices and transfer safeguards follow applicable law and agreed terms. Restricted clinical records must not be processed in a noncompliant location. | A broken table row in the record (the fourth row of the residency table), kept as a row; the internal legal-assessment note stays out. |
| The release page must distinguish implemented, evidenced controls from planned controls. | (removed) | Internal release instruction, not text for readers. |
| These commitments require operational evidence before publication. | (removed) | Internal publication gate, not text for readers. |
| Publish only independently verified status and completed assessments. | (removed) | Internal publication instruction, not text for readers. |
| Report privacy or security concerns to legal@academorix.com pending confirmation of dedicated privacy and security channels. | Report privacy or security concerns to legal@academorix.com. | Internal note (pending confirmation of channels), not text for readers. |
| see https://status.academorix.com (verify link and ownership). | see https://status.academorix.com. | Internal verification note (the status page is already linked from the site). |

## Follow-up changes (CTO rulings, 27 November 2026)

Made after the texts were taken from the record, on the CTO's rulings of 27 November 2026 (Idris), with
the owner's approvals relayed. Each is listed here; the record itself is unchanged.

### The company's name and the legal contact come from the settings (ACA-2113, ACA-1180)

| Change | Where | Why |
|---|---|---|
| Every "Figentra Technologies FZ-LLC" is written `{{company}}`, filled by the site from `@academorix/domain` `COMPANY_FACTS.legalName` (the company-name rule's `COMPANY_NAME`). | Academy Terms 1, End User Terms 1, Privacy Policy 1, DPA summary and 1 | Owner decision (28 Nov 2026, ACA-2547): the entity is its registered name, "Figentra Technologies FZ-LLC", built from one switch point (`LEGAL_FORM`), with no licence number, authority or address until the new licence exists; one setting, never a literal, so a change of entity is made once. |
| Every "legal@academorix.com" is written `{{legalContact}}`, filled from `LEGAL_CONTACT_EMAIL` beside the company facts. | All nine texts | CTO ruling 8: the contact is read from the central setting; it stays the legal mailbox (the privacy@ mailbox is the owner's and is not activated). |

### Video analysis in the Netherlands: the one addition to the approved text (for Qossai to confirm)

| Change | Where | Why |
|---|---|---|
| Added: "Some features process data outside Qatar: AI features in Ireland (Amazon Bedrock) and the United States (Anthropic), and video analysis in the Netherlands (Google Cloud). Only the results are kept, and they're stored in Qatar." | Privacy Policy 8, DPA 5, Responsible AI 4, Trust Center "Data residency" | Legal ruling (27 Nov 2026): processing in the EU or US with consent, storage in Doha. The sentence is the final family consent copy, word for word (CTO ruling 27 Nov). |
| Added: "Video analysis GPU processing runs on Google Cloud in the Netherlands (europe-west4): footage is processed there transiently and is not stored there." | Privacy Policy 8, DPA 5, Responsible AI 4 (with "Only the analysis results are kept, stored in Qatar."), Trust Center "Data residency" | The GPU job runs in europe-west4, storage stays in me-central1 (`infra/gcp-vision`). |
| Added to the operations: "and for transient video-analysis GPU processing in the Netherlands (Google Cloud, europe-west4)". | DPA Annex A | The same processing, in the processing details. |
| Added row: "Video analysis (GPU processing): Netherlands — Google Cloud (europe-west4); transient, no storage". | Trust Center residency list | The same processing, in the residency list. |
| "Other provider processing and support may occur outside the primary hosting region." → "... outside Qatar, as listed under Service providers." | Trust Center "Data residency" | Names the place instead of a vague hosting region (CTO ruling 27 Nov). |

### The courts of Academy Terms 20 (CTO ruling 6, decision 24)

| Change | Where | Why |
|---|---|---|
| "Competent courts of [emirate to be confirmed]" → the record's wording, naming the emirate of decision 24 | Academy Terms 20 | CTO-approved EMIRATE_ONLY entry for `terms.en.md` and its generated module (27 Nov 2026). UAE law, the 30-day amicable process, urgent relief and mandatory local rights stay as the record says; no licence detail anywhere. |

### The service providers, from facts (CTO ruling 7)

| Change | Where | Why |
|---|---|---|
| The placeholder is replaced by the providers, their roles and locations: Google Cloud (primary hosting and storage, Doha, me-central1), Encore Cloud (deployment and operations), Cloudflare (edge network, global), Stripe (payments), Resend (email), Expo (push notifications), Sentry (error monitoring, Germany, EU, no personal data), Amazon Bedrock (AI, Ireland), Anthropic (AI, United States), Google Cloud (video-analysis GPU processing, Netherlands, europe-west4, transient, no storage; in the DPA, Google Cloud EMEA), Better Stack (monitoring and status page); Twilio and Unifonic (SMS), Footbar and PostHog only when the academy turns the feature on. | Privacy Policy 7, DPA Annex C, Trust Center "Service providers" | Decision 3 (providers named directly), each checked against the repository's configuration; anything not verifiable stays out (README, "To confirm"). |
| "Sentry (error monitoring)" → "Sentry (error monitoring, Germany (EU); no personal data: no user, IP, screenshots or replay)". | Cookie & Tracking Policy 3 | CTO ruling 4: all three DSNs ingest at ingest.de.sentry.io in staging and production; a factual completion, not a policy change. |

## Before v2.2 is served

v2.2 is built but not served. The owner flips the server-side setting `legal.version` to `2.2`
(`LEGAL_VERSION=2.2` for the build and the Worker of an environment) and names the effective date
(`legal.effectiveDate`, `LEGAL_EFFECTIVE_DATE=YYYY-MM-DD`). Until then every environment serves v1.0.
The record's own release conditions (management's publication authorization, the verified provider list,
counsel's points, notices and acceptance records) are the owner's and counsel's, not this folder's.

## v2.2.1: the AI route and Sweden, 2 December 2026 (ACA-3058, ACA-2554)

Owner decision of 2 December 2026 (FIG-88: "I sign the AI texts"; AI is on for launch on 14 December 2026;
counsel reviews after launch) and the CTO rulings of the same day. The approved v2.2 folder is a frozen record
and stays as it is; v2.2.1 is v2.2 with the corrections below and nothing else. The server-side setting that
serves it is still `legal.version` = `2.2` (the v2.2 line); the version line reads "Version 2.2.1".

| Change | Where | Why |
|---|---|---|
| "Certain AI analysis is performed in Ireland (Amazon Bedrock) and in the United States (Anthropic, Claude)." → "Academorix AI requests are processed in the United States or the European Union, and are not used to train models: in the United States by Anthropic (Claude), the default AI provider, and in Sweden by Amazon Bedrock (eu-north-1)." | Academy Terms, End User Terms, Privacy Policy 8, DPA 5, Responsible AI 4, Trust Center "Data residency" | The Claude API is the default AI provider (ACA-2554); the one AI sentence of the website (ACA-2817) word for word; Amazon Bedrock runs in Sweden (`eu-north-1`), and no Bedrock route exists in Ireland (CTO ruling 4). |
| The family consent sentence: "AI features in Ireland (Amazon Bedrock)" → "AI features in Sweden (Amazon Bedrock)" | Privacy Policy 8, DPA 5, Responsible AI 4, Trust Center "Data residency" | A correction to the words the live family consent screen already shows (Sweden since 28 Nov 2026, ACA-2543), not a new consent text. |
| "processed in Ireland by Amazon Bedrock or in the United States by Anthropic (Claude)" → "processed in the United States by Anthropic (Claude), the default AI provider, or in Sweden by Amazon Bedrock (eu-north-1)" | Privacy Policy 6 | As above. |
| "AI inference in Ireland (Amazon Bedrock) or the United States (Anthropic Claude)" → "AI inference in the United States (Anthropic Claude) or Sweden (Amazon Bedrock, eu-north-1)" | DPA Annex A | As above. |
| "Amazon Bedrock: AI analysis, Ireland" and "Anthropic: AI analysis, United States" → "Anthropic: AI analysis (Claude), United States, the default AI provider" and "Amazon Bedrock: AI analysis, Sweden (eu-north-1), the fallback AI provider" | Privacy Policy 7, DPA Annex C, Trust Center "Service providers" | As above; the default provider is listed first. |
| "AI analysis / inference: Ireland (Amazon Bedrock)" and "United States — Anthropic (Claude)" → "United States — Anthropic (Claude), the default AI provider" and "Sweden (eu-north-1) — Amazon Bedrock, the fallback AI provider" | Trust Center "Data residency" | As above. |
| "Amazon Bedrock is confirmed by management as the AI processing provider in Ireland." → "Management has confirmed Anthropic (Claude, United States) as the default AI processing provider and Amazon Bedrock (Sweden, eu-north-1) as the fallback." | Responsible AI 4 | The owner's statement (FIG-88, 2 Dec 2026, "I sign the AI texts"). |
| The version line of every text: "Version 2.2" → "Version 2.2.1" | All nine texts | A corrected text is a new version (`SHA256SUMS`). |

Athlete data: v2.2 has no academy-choice wording for athlete data, so the CTO's ruling that a request carrying
athlete data runs only on Amazon Bedrock in Sweden, whatever the academy chose (the operator gate
`ai.provider.anthropicAthleteData` stays off in production), needs no sentence here; it is stated in the in-force
v1.0.3 (privacy section 8 and 10, DPA Annex C). Hosting (Doha, Qatar) is unchanged here: the hosting move has its
own issue (ACA-3060).
