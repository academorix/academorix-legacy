# Academorix legal documents v1.0: changes against origin/main

Prepared by Rania · Legal (AI), an AI role of the Figentra team, on 23 November 2026. These are drafts for the owner's
sign-off and the CTO's rendering. They are not legal advice and have not been reviewed by a lawyer: legal review is
deferred by the owner (decision of 23 November 2026), who accepts that risk. Every point a lawyer should revisit is in
section 10.

## 1. Source and scope

- **Commit read:** `origin/main` at `1b775d5e5816e30a788932c9e4012edd7ae92d3a` (merge of PR #1006, 23 Nov 2026 07:02 +0200).
- **English source:** `apps/web/lib/marketing/content/docs/legal.ts` (built by clause functions). The full text was
  rebuilt by running the module's own `legal()` and `clauseBlocks()` functions on a scratch copy, so clause numbers,
  the short-version box and the contents list come out exactly as the site builds them.
- **Arabic source:** `apps/web/lib/marketing/content/ar/legal.ts` (`STRINGS`, keyed by the English). Every unchanged
  sentence uses the existing Arabic word for word. Only changed sentences were newly translated (section 8). The three
  titles come from `apps/web/lib/marketing/content/ar/pages.ts`, unchanged.
- **In scope:** Terms of service, Privacy policy, Data processing agreement.
- **Out of scope (not touched):** the cookie policy and the delete-account page. Both still say "Figentra Technologies
  LLC" and other things that now conflict (section 9).
- **Cross-checked against:** the signed pilot agreement v1.4
  (`.claude/worktrees/oryx-agreement/pilot-agreement-v1.4.md`), clauses 6.5, 6.6 to 6.10, 10.3 to 10.5 and 11.5.

### Files

| File | What it is |
|---|---|
| `terms.en.md`, `terms.ar.md` | Terms of service, 21 clauses |
| `privacy.en.md`, `privacy.ar.md` | Privacy policy, 18 clauses |
| `dpa.en.md`, `dpa.ar.md` | Data processing agreement, 18 clauses (14 clauses and annexes A to C, then Contact) |

Notes for rendering: each file starts with the title, then the header line, the "English prevails" line, the summary,
the contents list, the boxed short version (a blockquote), then the numbered clauses. Contents numbers are escaped
(`1\.`) so they don't turn into ordered lists. The Arabic files are wrapped in `<div dir="rtl" lang="ar">` with blank
lines around it, so CommonMark renders the Markdown inside right to left. Digits stay Western, as on the site.

## 2. Changes common to all three documents

| # | Old | New | Why |
|---|---|---|---|
| C1 | Boxed notice "Pending legal review — English prevails": "This document is a draft prepared for review by our legal counsel… It may change before it takes effect on [effective date — to be set on approval]." and "Until then, any signed order form or agreement… governs… Last updated: 29 September 2026." | Removed. Replaced by the header line **"Version 1.0 · Effective 1 December 2026"** and the line "If a translation differs from the English version, the English version prevails." | Decision 3 (status) and decision 4 (effective date) |
| C2 | Page metadata `seo.noIndex: true` in `legal()` | Not part of the text. **The CTO must remove `noIndex` in `legal.ts` when publishing** (I changed only my scratch copy). | Decision 3 |
| C3 | "Academorix is a brand of Figentra Technologies LLC, a limited liability company in the United Arab Emirates." | "Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company registered in Ras Al Khaimah, United Arab Emirates. Its company details are in the Contact section at the end." | Decision 1. RAKEZ, the licence number and the address sit on the company-details line in Contact only (house rule: they appear in contracts and on the legal pages' company-details line). |
| C4 | Every "Figentra Technologies LLC" | "Figentra Technologies FZ-LLC" (Arabic: "فيجينترا تكنولوجيز ش.م.ح-ذ.م.م") | Decision 1 |
| C5 | Contact line "Figentra Technologies LLC, United Arab Emirates." | "Figentra Technologies FZ-LLC, a free zone limited liability company registered with the Ras Al Khaimah Economic Zone (RAKEZ), licence number 47034892. Registered address: VUNE3340, Compass Building, Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates." | Decision 1 |
| C6 | One address for everything: legal@academorix.com | legal@ for legal notices, privacy@ for privacy requests, security@ for security reports | Decision 1 (contacts) |

## 3. Terms of service (`terms.en.md`)

| # | Where | Old → New | Why |
|---|---|---|---|
| T1 | Header | Pending-review box → version header | C1 |
| T2 | Summary, short version bullet 1 | LLC → FZ-LLC | Decision 1 |
| T3 | Short version bullet 5 | "Families pay your academy through Stripe." → "Families pay your academy directly: at its desk, or through Stripe if the academy switches on online payments." The rest of the bullet is unchanged. | Decision 5. The old line read as if every family pays by Stripe. Stripe stays, but only "when enabled". |
| T4 | §1, paragraph 1 | Entity sentence | C3, C4 |
| T5 | §2, paragraph 3 | "tell us promptly at the address in section 21" → "at the security address in section 21" | C6: suspected unauthorised access goes to security@ |
| T6 | §4, paragraph 4 | "Figentra Technologies LLC is not currently registered for VAT" → FZ-LLC | Decision 1 |
| T7 | §5, new first paragraph | Added: "Families pay their fees to the Academy. If the Academy collects fees itself, for example at its desk, the Service records the fee plans, invoices and payments the Academy enters, and we do not receive, hold or pass on that money." | Decision 5. Matches pilot agreement v1.4 cl. 3.5. General wording, not pilot-only. |
| T8 | §5, refund rules, bullet 4 | "whether the Academorix payment fee is returned when a payment is refunded is [to be confirmed]." → "when an online payment is refunded, the Academorix payment fee is returned in proportion to the amount refunded, so all of it on a full refund. Stripe's own fees follow Stripe's terms." | Decision 4 (resolve placeholders from the code). Evidence: `services/money/commerce/stripe.ts` lines 111 and 551 (`refund_application_fee: true`: "all of the fee on a full refund, a proportional part on a partial") and `services/money/commerce/README.md` line 238. |
| T9 | §12, paragraph 2 | "Customer Data is hosted in the United Arab Emirates (Amazon Web Services, UAE region), as disclosed in our Trust Center. Enterprise customers can discuss other data locations with us." → two paragraphs: hosted on Google Cloud in Doha, Qatar (me-central1), backups included; intent to move to AWS UAE (me-central-1) when ready; at least 14 days' written notice before a move; Enterprise sentence kept. "As disclosed in our Trust Center" dropped, because the Trust Center still says UAE (section 9). | Decision 2 |
| T10 | §16, paragraphs 3 and 4 | Old: cap = fees paid and payable in the 12 months before the event, in any 12-month period; trial floor "[USD 100 — for counsel to confirm]"; bracket "[For counsel to confirm: a higher cap for breaches of the DPA, and whether the payment of fees and the indemnities in section 17 sit outside the cap.]" New: (a) general cap = the greater of fees paid in the 12 months before the claim and AED 10,000, covering the section 17 indemnities; (b) DPA and data-protection breaches capped at AED 50,000, instead of the general cap; (c) no cap for breach of §11 confidentiality, fraud, gross negligence, wilful misconduct, the Academy's duty to pay fees due, or what the law won't allow limited. Paragraphs 1 and 2 of §16 are unchanged. | Decision 4. Matches pilot v1.4 cl. 10.3 to 10.5. Two choices are mine (section 6, rows PH4 and PH5). |
| T11 | §20, paragraph 3 | "…courts of the Emirate of Ras Al Khaimah have exclusive jurisdiction. [For counsel to confirm.]" → bracket removed, text kept | Decision 4. Matches pilot v1.4 cl. 11.5. |
| T12 | §21 Contact | Company line (C5); "Legal notices and privacy requests: legal@…" → "Legal notices: legal@academorix.com. Privacy requests: privacy@academorix.com. Security reports, including suspected unauthorised access: security@academorix.com." | Decision 1 |

Unchanged on purpose: plans, trial, plan fees, payment-fee rates, Stripe Connect clauses (decision 5: general product
terms stay); the AI clause (§9); the "English prevails" sentence in §19.

## 4. Privacy policy (`privacy.en.md`)

| # | Where | Old → New | Why |
|---|---|---|---|
| P-1 | Header | Pending-review box → version header | C1 |
| P-2 | Summary, short version bullet 1, §1 | LLC → FZ-LLC; entity sentence | C3, C4 |
| P-3 | Short version | "Analytics and session replay run only if you say yes." → "Analytics, advertising measurement and session replay run only if you say yes." | Decision 2 (check what the code really uses). The website loads Meta Pixel and Google Ads tags after an "Advertising" yes (`apps/web/lib/analytics.tsx` lines 35 to 43, `apps/web/components/land/states/consent-banner.tsx`), and the server sends conversions to Meta, GA4 and Google Ads (`services/comms/marketing/ad-conversions.ts`). The old policy did not say so. |
| P-4 | Short version, new bullet | "Academy data is hosted on Google Cloud in Doha, Qatar for now. We plan to move it to the UAE and will tell academies at least 14 days before we do." | Decision 2 |
| P-5 | Short version, last bullet | "Write to legal@" → "Write to privacy@" | C6 |
| P-6 | §3, new bullet | "advertising data, only if you say yes to advertising on our website: the advertising tags of Meta and Google on our website and, when you sign up an academy, a one-way hashed copy of your email address and an event id sent to them… We send no name, phone number or academy name." (The bullet before it now ends with ";" instead of ".") | As P-3. Facts from `ad-conversions.ts` lines 12 to 31 (SHA-256 email only, event id a hash of the tenant id, consent-gated). |
| P-7 | §5, new purpose | "to measure our own advertising on our website: your consent;" | As P-3 |
| P-8 | §8, new recipient | "advertising platforms (Meta and Google), only if you say yes to advertising on our website, as section 3 describes. They receive no academy records and nothing about children;" | As P-3. They are recipients for our own marketing, not sub-processors. |
| P-9 | §8, sub-processor list and note | New list (section 7). Note "This list will be confirmed before general availability. The current list… is published in our Trust Center." → "Before we add or replace a sub-processor, we update this list and give the notice our DPA sets out." | Decisions 2 and 3 (draft wording out; Trust Center is out of date) |
| P-10 | §9 | Adds "advertising tags on the website (Meta Pixel and Google Ads)" to what runs only after a yes | As P-3 |
| P-11 | §10, paragraph 1 | "Academy data is hosted in the United Arab Emirates (Amazon Web Services, UAE region), as disclosed in our Trust Center." → hosted on Google Cloud in Doha, Qatar (me-central1), backups included; intent to move to AWS UAE; at least 14 days' written notice before a move | Decision 2 |
| P-12 | §10, new paragraph 2 | The transfer basis for Qatar in plain words: data is stored outside the UAE (and outside the Kingdom for Saudi academies); safeguards relied on: Qatar's own personal-data law, the data protection terms in our Google Cloud contract, and each academy's instruction to host there. **For counsel later (section 10, item 1).** Not marked in the published text, because a public policy should not carry internal notes. | Decision 2 |
| P-13 | §10, paragraph 3 | Provider examples updated: PostHog (EU); Anthropic (US) or Amazon Bedrock (EU, Sweden), only when AI is on; Stripe, Cloudflare, Resend, Twilio, Unifonic and Expo operate international networks | Decision 2 |
| P-14 | §10, paragraph 4 | Last sentence "We will tell academies before moving their data to another hosting region." removed (now in paragraph 1, with 14 days) | Decision 2 |
| P-15 | §11 | "analytics data: [retention period — to be confirmed in each provider's settings];" → "analytics data, including session replay recordings: up to 14 months;" | Decision 4 (section 6, row PH6) |
| P-16 | §13 | Adds "and within 48 hours of becoming aware of it" to the notice to the academy | Decision 4, to match the DPA |
| P-17 | §14 | "To use a right, write to legal@" → privacy@ | C6 |
| P-18 | §17 Contact | Company line (C5); legal@ → privacy@; adds "Report a security issue to security@academorix.com." | C5, C6 |

## 5. Data processing agreement (`dpa.en.md`)

| # | Where | Old → New | Why |
|---|---|---|---|
| D1 | Header | Pending-review box → version header | C1 |
| D2 | Summary, short version bullet 1, §1 paragraph 1 | LLC → FZ-LLC; entity sentence | C3, C4 |
| D3 | Short version, new bullet | "Your data is hosted on Google Cloud in Doha, Qatar for now. We give you at least 14 days' written notice before we move it to another region." | Decision 2 |
| D4 | Short version, breach bullet | "We notify you of a personal data breach without undue delay." → adds "and within 48 hours of becoming aware of it." | Decision 4 |
| D5 | §8, paragraph 1 | "Customer Personal Data is hosted in the United Arab Emirates (Amazon Web Services, UAE region), as disclosed in our Trust Center. We will tell the Academy before moving its data to another hosting region." → hosted on Google Cloud in Doha, Qatar (me-central1), backups included; intent to move to AWS UAE (me-central-1); new sentence "The Academy instructs us to host Customer Personal Data in the region described in this section." | Decision 2. The instruction sentence gives the processor a documented instruction for the Qatar hosting (for counsel later, section 10, item 1). |
| D6 | §8, new paragraph 2 | "We will give the Academy written notice at least 14 days before we move its Customer Personal Data to another hosting region, stating the new region and the planned date. After a move is complete, we delete the copies held in the old region, including backups, within 90 days, and confirm the deletion in writing on request." | Decision 2 (14 days' notice; the legal pages promise to tell the academy before a move). The 90-day deletion of old copies follows pilot v1.4 cl. 6.9. |
| D7 | §10, paragraph 1 | "within [48 hours — for counsel to confirm]" → "within 48 hours" | Decision 4 |
| D8 | §14 | "Each party's liability under this DPA is subject to the limitations in the Terms [— for counsel to confirm]." → "Each party's total liability under this DPA, and for breaches of Data Protection Law in connection with Customer Personal Data, is limited to AED 50,000, as section 16 of the Terms sets out. That limit does not apply to fraud, gross negligence, wilful misconduct, breach of confidentiality, or any liability that the law does not allow to be limited." The precedence sentence is unchanged. | Decision 4 |
| D9 | Annex B (§16) | "automated backups, with restores rehearsed;" → "automated backups, kept in the same hosting region, with restores rehearsed;" | Decision 2 (backups in me-central1) |
| D10 | Annex C (§17) | New sub-processor list and note (section 7). The lead-in "Sanity and Google Analytics 4 serve our website only…" is unchanged. | Decisions 2 and 3 |
| D11 | §18 Contact | Company line (C5); "Legal and data protection: legal@…" → "Legal: legal@academorix.com. Data protection: privacy@academorix.com. Security reports: security@academorix.com." | C5, C6 |

Unchanged on purpose: the 30 days' notice for a new or replacement sub-processor (§7). AWS is listed now as the planned
host (section 7), so the move to AWS needs only the 14 days' move notice, not a second 30-day sub-processor notice.

## 6. Placeholders and the values chosen

No bracket remains in any of the six files (checked with `grep -c "\["`: 0 in each).

| # | Placeholder (origin/main) | Value chosen | Source |
|---|---|---|---|
| PH1 | "[effective date — to be set on approval]" (all documents) | 1 December 2026, in the header line | Decision 4 |
| PH2 | Terms §5: payment fee on refund "[to be confirmed]" | Returned in proportion to the amount refunded; all of it on a full refund | The code: `services/money/commerce/stripe.ts` lines 111, 551 |
| PH3 | Terms §16: trial cap "[USD 100 — for counsel to confirm]" | Gone. The general cap is the greater of 12 months' fees paid and AED 10,000, so an academy on trial or read-only gets AED 10,000. | Decision 4; pilot v1.4 cl. 10.3 |
| PH4 | Terms §16: "[…a higher cap for breaches of the DPA…]" | AED 50,000 for DPA and data-protection breaches, in place of the general cap | Decision 4; pilot v1.4 cl. 10.4 |
| PH5 | Terms §16: "[…whether the payment of fees and the indemnities in section 17 sit outside the cap.]" | **My choice, flagged:** fees the Academy owes are outside the cap; the indemnities are inside the general cap. The owner's list of uncapped items did not cover these two. Keeping our IP indemnity inside the cap is the cautious option for Figentra; leaving unpaid fees outside the cap is standard. | Decision 4 (resolve every bracket); section 10, item 4 |
| PH6 | Privacy §11: analytics retention "[to be confirmed in each provider's settings]" | Up to 14 months, session replay included. The code sets no retention: `docs/policies/ai-retention.md` line 37 says "the PostHog project's retention, owner sets it in PostHog". 14 months is the ceiling that both tools can be set to; **the owner must set GA4 and PostHog to 14 months or less before 1 December** (section 9, A1), or this sentence is wrong. | Decision 4 |
| PH7 | Terms §20: "[For counsel to confirm.]" after the RAK courts sentence | Removed; RAK courts kept | Decision 4; pilot v1.4 cl. 11.5 |
| PH8 | DPA §10: "[48 hours — for counsel to confirm]" | 48 hours | Decision 4; pilot v1.4 cl. 6.5 |
| PH9 | DPA §14: "[— for counsel to confirm]" after "subject to the limitations in the Terms" | AED 50,000 for the DPA and data-protection breaches, with the same exclusions as the Terms | Decision 4; pilot v1.4 cl. 10.4 and 10.5 |

## 7. Sub-processors

The same list appears in Privacy §8 and DPA Annex C. Each was checked against `origin/main` (commit above). "Real" means
the code calls the provider with an Academorix-held credential, or the owner has stated the fact.

### 7.1 Listed

| Provider | What it does | Where (as stated) | Evidence |
|---|---|---|---|
| Google Cloud | Hosting, databases, file storage, backups | Doha, Qatar (me-central1) | Owner swap of 22 to 23 Nov; pilot v1.4 cl. 6.6. **Not in code on `origin/main`:** `git grep` for `me-central1`, `production-gcp` and `gcp` finds no deployment config. |
| Encore Cloud | Provisions and deploys into our Google Cloud project; receives tracing metadata; stores no academy data | n/a | Owner fact (decision 2); `services/encore.app` (app id). See A4 below on tracing. |
| Amazon Web Services | Planned host, UAE (me-central-1); no academy data until the move | UAE | `services/lib/env-config.ts` (`prod-aws`, `me-central-1`); `services/platform/website/migrations/2_seed_providers_and_promotion.up.sql` (`aws` row) |
| Stripe | Plan fees; family payments and payouts when an academy switches on online payments | Not stated (international network) | `services/money/commerce/stripe.ts`, `services/platform/tenancy/billing-provider.ts`; `website/migrations/5_owner_answers_2026_11_16.up.sql` (subprocessor yes) |
| Resend | Transactional email | Not stated | `services/platform/notifications/channels.ts` (default `email.provider` is `resend`); `services/platform/website/provider-catalogue.ts` (owner, 16 Nov: "Resend is OUR email provider") |
| Twilio | SMS and sign-in verification codes | Not stated | `services/platform/notifications/sms-config.ts`, `services/platform/identity/secrets.ts` (Twilio Verify); `provider-catalogue.ts` `SUBPROCESSOR_FROM_CODE` (locked yes) |
| Unifonic | SMS | Not stated | `sms-config.ts`; `provider-catalogue.ts` `SUBPROCESSOR_FROM_CODE` (locked yes); `website/migrations/3_managed_sms_subprocessors.up.sql` |
| Expo | Push notifications to the mobile apps | Not stated | `channels.ts` (`ExpoAccessToken`); `provider-catalogue.ts` ("services/platform/notifications sends through Expo") |
| Cloudflare | Website hosting and delivery, attack protection, routing of traffic to the Service, academies' own web addresses | Not stated | `services/platform/tenancy/cloudflare.ts` (custom domains); `EdgeWorkerSharedSecret` in ten `encore.service.ts` files ("the client IP our own Workers forward"); `website/migrations/5_…` (subprocessor yes) |
| Sanity | Website content; no academy data | n/a | `services/platform/website/content-sanity.ts` |
| PostHog | Product analytics and masked replay, with consent | EU | `https://eu.i.posthog.com` in `apps/` |
| Google Analytics 4 | Website analytics, with consent; no academy data | n/a | `apps/web/lib/analytics.tsx` (`NEXT_PUBLIC_GA_ID`) |
| Footbar | Optional wearables, with guardian consent | Not stated | `services/coaching/wearables/config.ts` |
| Better Stack | Status page | Not stated | `website/migrations/5_…` comment ("The System status page is a real page (Better Stack)"). No code integration; kept from v0 because the status page is live. |
| Anthropic | Academorix AI, only when an academy turns AI on | United States | `services/platform/ai/config.ts` (`DEFAULT_PROVIDER = "anthropic"`); `packages/academorix/api/src/flags.ts` `ai.anthropic.inferenceGeo` = `us`; `ai.engine` production default `false` |
| Amazon Bedrock | Academorix AI, only if switched to from the Claude API | EU (Sweden) | `config.ts`; `flags.ts` `ai.bedrock.region` locked to `eu-north-1` |

### 7.2 Removed from the old list

| Provider | Why |
|---|---|
| Amazon Web Services as the current host | Decision 2: production is on Google Cloud Doha. AWS stays as the planned host. |
| Amazon Textract (OCR, EU Ireland) | Off in every environment: flag `documents.ocr.textract` (`packages/academorix/api/src/flags.meta.ts`, "waits for the owner's decision on a UAE-resident OCR provider"); `services/platform/ocr/providers.ts`. |
| Cloudflare Stream (community video) | Off in every environment: flag `community.video.available`, all defaults `false` (`flags.ts`). Cloudflare itself stays listed. |

Before any of these is switched on, it must go back on the list with the 30 days' notice in DPA §7.

### 7.3 Checked and not listed

| Provider | Why not listed |
|---|---|
| Amazon SES (email) | Alternative path, used only if `email.provider` is set to `ses`; the default is Resend (`services/lib/env-config.ts`, `channels.ts`). |
| AWS GuardDuty malware scanning | `services/platform/files/scan.ts` scans only in environments named `staging`, `prod`, `staging-aws`, `prod-aws`; any other name is "not configured" (files stay unscannable, fail closed). The Google Cloud production environment is not in that list on `origin/main`. **If the CTO turns scanning on for production, uploaded files are copied to an AWS bucket and AWS (GuardDuty) must be listed first.** |
| AWS Batch (video analysis worker) | `services/coaching/video-analysis/batch-config.ts` assumes an AWS runtime role; not available on Google Cloud. Video analysis is not in the pilot. |
| Didit (identity verification) | Flag `verification.provider.didit` production default `false` (`flags.ts`). |
| WhatsApp (Meta) | Status "coming" (`provider-catalogue.ts` `OWNER_STATUS`). |
| context.dev (brand import) | Off everywhere; DPIA unsigned (`AGENTS.md`, PII table). |
| Intercom | Owner rule: never a sub-processor of ours (`provider-catalogue.ts`). |
| Chatwoot, Twenty, GlitchTip (support chat, CRM, error reports) | Self-hosted, so not outside processors (`provider-catalogue.ts` `SUBPROCESSOR_FROM_CODE`, evidence strings say "UAE"). Their real host was not verified (A5). |
| Slack (ops alerts) | Ids, counts and statuses only, no personal data (`services/platform/support/AGENTS.md`, `ops-slack.ts`). |
| Meta, Google Ads, GA4 Measurement Protocol (ad conversions) | Recipients for our own advertising, not processors of academy data. Now disclosed in Privacy §3, §5, §8 and §9. |
| Sign-in with Google, Apple, Microsoft, UAE PASS | Identity providers the user chooses; not our processors. Not named in the policy (section 10, item 15). |
| Google Calendar and other connected services | Third-party services the academy or user connects (Terms §10). |
| Google Wallet, Apple Wallet | `services/platform/wallet` has credentials; I did not verify whether they are on in production. Check before 1 December (A7). |
| Browser push services (web push) | Payloads are sent encrypted to the browser vendor's push service (`channels.ts`, VAPID); not listed. |
| ZATCA | Saudi tax authority, a public authority, not a processor. |
| Infisical | Secrets only, no personal data. |

## 8. Arabic sentences for the Arabic reviewer

Every Arabic sentence below is new or changed. Everything else in the `.ar.md` files is the existing translation from
`content/ar/legal.ts`, word for word. Please check in particular: the Arabic legal name "فيجينترا تكنولوجيز ش.م.ح-ذ.م.م"
(as given by the owner); the Arabic for RAKEZ ("المنطقة الاقتصادية لرأس الخيمة (راكز)") and the translated address
(the unit number VUNE3340 stays in Latin); "hash" left in Latin in brackets; and amounts written "10,000 AED" to match
the existing "100 USD" style. Sentences that repeat (the entity sentence, the sub-processor list) appear once per
document and use the same Arabic each time.

### Terms (terms.ar.md)

1. **Header** — EN: “Version 1.0 · Effective 1 December 2026”
   - AR: الإصدار 1.0 · يسري اعتباراً من 1 ديسمبر 2026
2. **Header** — EN: “If a translation differs from the English version, the English version prevails.”
   - AR: إذا اختلفت أي ترجمة عن النسخة الإنجليزية، تكون النسخة الإنجليزية هي المعتمدة.
3. **Summary** — EN: “The agreement between Figentra Technologies FZ-LLC, which operates Academorix, and the academies that use it.”
   - AR: الاتفاقية بين شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م، المشغّلة لـAcademorix، والأكاديميات التي تستخدمه.
4. **Short version** — EN: “These terms are a contract between your academy and Figentra Technologies FZ-LLC, which operates Academorix.”
   - AR: تُشكّل هذه الشروط عقداً بين أكاديميتك وشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م التي تُشغّل Academorix.
5. **Short version** — EN: “Families pay your academy directly: at its desk, or through Stripe if the academy switches on online paymen…”
   - AR: تدفع العائلات لأكاديميتك مباشرةً: لدى مكتبها، أو عبر Stripe إذا فعّلت الأكاديمية المدفوعات الإلكترونية. وأكاديميتك هي التاجر، وهي التي تضع سياسة الاسترداد الخاصة بها.
6. **§1 About these terms** — EN: “These terms of service (the “Terms”) govern access to and use of Academorix. Academorix is a brand of Figen…”
   - AR: تحكم شروط الخدمة هذه (“الشروط”) الوصول إلى Academorix واستخدامها. Academorix علامة تجارية لشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م، وهي شركة منطقة حرة ذات مسؤولية محدودة مسجّلة في رأس الخيمة، الإمارات العربية المتحدة. وترد بيانات الشركة في بند التواصل في نهاية هذه الوثيقة. وفي هذه الشروط، يُقصد بـ“Figentra” و“نحن” وضمائر المتكلم شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م.
7. **§2 Accounts and eligibility** — EN: “You are responsible for your Authorised Users and for what they do in the Service. Keep sign-in details con…”
   - AR: أنت مسؤول عن المستخدمين المصرّح لهم التابعين لك وعمّا يقومون به في الخدمة. ويجب عليك الحفاظ على سرية بيانات تسجيل الدخول، واشتراط تسجيل الدخول متعدد العوامل للمسؤولين، وإبلاغنا فوراً على عنوان البلاغات الأمنية الوارد في البند 21 إذا اشتبهت في أي وصول غير مصرّح به.
8. **§4 Fees, billing and taxes** — EN: “Prices exclude VAT and other taxes. Figentra Technologies FZ-LLC is not currently registered for VAT. If it…”
   - AR: لا تشمل الأسعار ضريبة القيمة المضافة وغيرها من الضرائب. وشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م غير مسجّلة حالياً لأغراض ضريبة القيمة المضافة. وفي حال تسجيلها، ستُضاف ضريبة القيمة المضافة إلى الرسوم حيثما كان ذلك منطبقاً، وسنُصدر فواتير ضريبية. وإذا أوجب القانون عليك اقتطاع ضريبة من أي مبلغ تدفعه لنا، فستدفع المبلغ الإضافي اللازم لنتسلّم الرسوم كاملة، ما لم ينصّ نموذج الطلب الخاص بك على خلاف ذلك.
9. **§5 Payments from families** — EN: “Families pay their fees to the Academy. If the Academy collects fees itself, for example at its desk, the S…”
   - AR: تدفع العائلات رسومها إلى الأكاديمية. وإذا كانت الأكاديمية تحصّل الرسوم بنفسها، كأن تحصّلها لدى مكتبها، فإن الخدمة تسجّل خطط الرسوم والفواتير والمدفوعات التي تُدخلها الأكاديمية، ولا نتسلّم تلك الأموال ولا نحتفظ بها ولا نحوّلها.
10. **§5 Payments from families** — EN: “when an online payment is refunded, the Academorix payment fee is returned in proportion to the amount refu…”
   - AR: عند استرداد دفعة إلكترونية، تُرَدّ رسوم الدفع الخاصة بـAcademorix بنسبة المبلغ المسترد، فتُرَدّ كاملةً عند الاسترداد الكامل. أما رسوم Stripe نفسها فتخضع لشروط Stripe.
11. **§12 Security and data location** — EN: “Customer Data, including backups, is hosted on Google Cloud in Doha, Qatar (region me-central1). We intend …”
   - AR: تُستضاف بيانات العميل، بما فيها النسخ الاحتياطية، على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات العربية المتحدة (المنطقة me-central-1) عندما تصبح تلك البيئة جاهزة.
12. **§12 Security and data location** — EN: “We will give you at least 14 days' written notice before we move your Customer Data to another hosting regi…”
   - AR: سنُقدّم لك إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بيانات العميل الخاصة بك إلى منطقة استضافة أخرى. ويمكن لعملاء Enterprise مناقشة مواقع أخرى للبيانات معنا.
13. **§16 Limitation of liability** — EN: “Except as set out below, each party's total liability arising out of or in connection with these Terms is l…”
   - AR: باستثناء ما هو منصوص عليه أدناه، تقتصر المسؤولية الإجمالية لكل طرف، الناشئة عن هذه الشروط أو المتعلقة بها، على المبلغ الأعلى من بين: الرسوم التي دفعتها الأكاديمية مقابل الخدمة خلال الأشهر الـ12 السابقة للمطالبة، أو 10,000 AED. ويشمل هذا الحد أيضاً التعويضات الواردة في البند 17.
14. **§16 Limitation of liability** — EN: “Each party's total liability for breaches of the DPA or of data protection law in connection with Customer …”
   - AR: تقتصر المسؤولية الإجمالية لكل طرف عن مخالفات اتفاقية معالجة البيانات أو قانون حماية البيانات فيما يتعلق ببيانات العميل على 50,000 AED. ويسري هذا الحد على تلك المطالبات بدلاً من الحد الوارد أعلاه.
15. **§16 Limitation of liability** — EN: “No limit in this section applies to breach of section 11 (Confidentiality), fraud, gross negligence, wilful…”
   - AR: لا يسري أي حد وارد في هذا البند على مخالفة البند 11 (السرية)، أو الاحتيال، أو الإهمال الجسيم، أو سوء السلوك المتعمّد، أو التزام الأكاديمية بسداد الرسوم المستحقة، أو أي مسؤولية لا يُجيز القانون تقييدها.
16. **§20 Governing law and disputes** — EN: “If the dispute is not resolved, the courts of the Emirate of Ras Al Khaimah have exclusive jurisdiction.”
   - AR: إذا لم تتم تسوية النزاع، تختص محاكم إمارة رأس الخيمة حصرياً بالنظر فيه.
17. **§21 Contact** — EN: “Figentra Technologies FZ-LLC, a free zone limited liability company registered with the Ras Al Khaimah Econ…”
   - AR: فيجينترا تكنولوجيز ش.م.ح-ذ.م.م (Figentra Technologies FZ-LLC)، شركة منطقة حرة ذات مسؤولية محدودة مسجّلة لدى المنطقة الاقتصادية لرأس الخيمة (راكز)، رخصة رقم 47034892. العنوان المسجّل: VUNE3340، مبنى كومباس، الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة.
18. **§21 Contact** — EN: “Legal notices: legal@academorix.com. Privacy requests: privacy@academorix.com. Security reports, including …”
   - AR: الإشعارات القانونية: legal@academorix.com. طلبات الخصوصية: privacy@academorix.com. البلاغات الأمنية، بما فيها الاشتباه في أي وصول غير مصرّح به: security@academorix.com.

### Privacy (privacy.ar.md)

19. **Header** — EN: “Version 1.0 · Effective 1 December 2026” (same sentence as an earlier item; same Arabic)
20. **Header** — EN: “If a translation differs from the English version, the English version prevails.” (same sentence as an earlier item; same Arabic)
21. **Summary** — EN: “How Figentra Technologies FZ-LLC, which operates Academorix, collects, uses and protects personal data, inc…”
   - AR: كيف تجمع شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م، المشغّلة لـAcademorix، البيانات الشخصية، بما فيها بيانات الأطفال، وتستخدمها وتحميها.
22. **Short version** — EN: “Figentra Technologies FZ-LLC runs Academorix. For our website and for Academorix accounts, we decide how pe…”
   - AR: تتولى شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م تشغيل Academorix. وفيما يخص موقعنا الإلكتروني وحسابات Academorix، فإننا نحدد كيفية استخدام البيانات الشخصية، أي أننا المتحكّم.
23. **Short version** — EN: “Analytics, advertising measurement and session replay run only if you say yes.”
   - AR: لا تعمل التحليلات وقياس الإعلانات وإعادة عرض الجلسات إلا بعد موافقتك.
24. **Short version** — EN: “Academy data is hosted on Google Cloud in Doha, Qatar for now. We plan to move it to the UAE and will tell …”
   - AR: تُستضاف بيانات الأكاديميات حالياً على Google Cloud في الدوحة، قطر. ونعتزم نقلها إلى الإمارات، وسنُخطر الأكاديميات قبل 14 يوماً على الأقل من ذلك.
25. **Short version** — EN: “You can access, correct, export or delete your data. Write to privacy@academorix.com.”
   - AR: يمكنك الاطلاع على بياناتك أو تصحيحها أو تصديرها أو حذفها. راسلنا على privacy@academorix.com.
26. **§1 Who we are and what this policy covers** — EN: “Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company registered in …”
   - AR: Academorix علامة تجارية لشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م، وهي شركة منطقة حرة ذات مسؤولية محدودة مسجّلة في رأس الخيمة، الإمارات العربية المتحدة. وترد بيانات الشركة في بند التواصل في نهاية هذه الوثيقة. ويُقصد بـ“نحن” وضمائر المتكلم في هذه السياسة شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م.
27. **§3 Personal data we collect as controller** — EN: “usage data: events in our apps, such as which feature was used, sent with opaque ids and only if you consen…”
   - AR: بيانات الاستخدام: الأحداث داخل تطبيقاتنا، مثل الميزة التي استُخدمت، وتُرسل بمعرّفات غير دالّة على الهوية ولا تُجمع إلا إذا وافقت على التحليلات، وسجلات الأمان التي نحتفظ بها دائماً؛
28. **§3 Personal data we collect as controller** — EN: “advertising data, only if you say yes to advertising on our website: the advertising tags of Meta and Googl…”
   - AR: بيانات الإعلانات، فقط إذا وافقت على الإعلانات في موقعنا الإلكتروني: وسوم الإعلانات التابعة لـMeta وGoogle في موقعنا، وعند تسجيلك أكاديمية، نسخة مُجزّأة أحادية الاتجاه (hash) من عنوان بريدك الإلكتروني ومعرّف للحدث نرسلهما إليهما، ليتمكّنا من قياس إعلاناتنا. ولا نرسل أي اسم أو رقم هاتف أو اسم أكاديمية.
29. **§5 How and why we use personal data** — EN: “to measure our own advertising on our website: your consent;”
   - AR: لقياس إعلاناتنا الخاصة في موقعنا الإلكتروني: موافقتك؛
30. **§8 Who we share data with** — EN: “advertising platforms (Meta and Google), only if you say yes to advertising on our website, as section 3 de…”
   - AR: منصات الإعلانات (Meta وGoogle)، فقط إذا وافقت على الإعلانات في موقعنا الإلكتروني، على النحو الموضّح في البند 3. ولا تتلقى أي سجلات للأكاديميات ولا أي بيانات عن الأطفال؛
31. **§8 Who we share data with** — EN: “Google Cloud — application hosting, databases, file storage and backups, in its Doha, Qatar region (me-cent…”
   - AR: Google Cloud — استضافة التطبيق وقواعد البيانات وتخزين الملفات والنسخ الاحتياطية، في منطقته في الدوحة، قطر (me-central1).
32. **§8 Who we share data with** — EN: “Encore Cloud — provisions and deploys the application into our Google Cloud project and receives tracing me…”
   - AR: Encore Cloud — يُجهّز التطبيق وينشره في مشروعنا لدى Google Cloud، ويتلقى بيانات التتبّع الوصفية. ولا يخزّن أي بيانات للأكاديميات.
33. **§8 Who we share data with** — EN: “Amazon Web Services — our planned hosting in its UAE region (me-central-1). It receives academy data only a…”
   - AR: Amazon Web Services — الاستضافة المخطّط لها في منطقته في الإمارات (me-central-1). ولا يتلقى بيانات الأكاديميات إلا بعد النقل، ومع الإشعار المنصوص عليه في اتفاقية معالجة البيانات الخاصة بنا.
34. **§8 Who we share data with** — EN: “Stripe — card and other online payments: plan fees, and, for academies that switch on online payments, fami…”
   - AR: Stripe — المدفوعات بالبطاقات وغيرها من المدفوعات الإلكترونية: رسوم الخطط، وكذلك، للأكاديميات التي تفعّل المدفوعات الإلكترونية، مدفوعات العائلات وصرف المستحقات (Stripe Connect).
35. **§8 Who we share data with** — EN: “Twilio — delivery of SMS messages and sign-in verification codes.”
   - AR: Twilio — إرسال الرسائل النصية القصيرة ورموز التحقق لتسجيل الدخول.
36. **§8 Who we share data with** — EN: “Unifonic — delivery of SMS messages.”
   - AR: Unifonic — إرسال الرسائل النصية القصيرة.
37. **§8 Who we share data with** — EN: “Cloudflare — hosting and delivery of our websites, protection against attacks, and routing of traffic to th…”
   - AR: Cloudflare — استضافة مواقعنا الإلكترونية وتوصيلها، والحماية من الهجمات، وتوجيه حركة البيانات إلى الخدمة، بما في ذلك عناوين الويب الخاصة بالأكاديميات.
38. **§8 Who we share data with** — EN: “Before we add or replace a sub-processor, we update this list and give the notice our DPA sets out.”
   - AR: قبل إضافة أي معالِج فرعي أو استبداله، نُحدّث هذه القائمة ونُقدّم الإشعار المنصوص عليه في اتفاقية معالجة البيانات الخاصة بنا.
39. **§9 Cookies and analytics** — EN: “We use strictly necessary cookies and similar storage to run our website and apps. Analytics (Google Analyt…”
   - AR: نستخدم ملفات تعريف الارتباط الضرورية تماماً ووسائل التخزين المماثلة لتشغيل موقعنا الإلكتروني وتطبيقاتنا. ولا تعمل التحليلات (Google Analytics 4 على الموقع الإلكتروني، وPostHog على الموقع الإلكتروني ولوحة التحكم)، ووسوم الإعلانات على الموقع الإلكتروني (Meta Pixel وGoogle Ads)، وإعادة عرض الجلسات إلا بعد موافقتك، ويمكنك تغيير اختيارك في أي وقت عبر “خيارات الخصوصية” في تذييل الصفحة. وتدرج سياسة ملفات تعريف الارتباط الخاصة بنا كل ملف تعريف ارتباط وكل مفتاح تخزين.
40. **§10 International transfers** — EN: “Academy data, including backups, is hosted on Google Cloud in Doha, Qatar (region me-central1). We intend t…”
   - AR: تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات العربية المتحدة (المنطقة me-central-1) عندما تصبح تلك البيئة جاهزة. وسنُقدّم للأكاديميات إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بياناتها إلى منطقة استضافة أخرى.
41. **§10 International transfers** — EN: “Hosting in Qatar means that academy data is stored outside the UAE and, for academies in Saudi Arabia, outs…”
   - AR: تعني الاستضافة في قطر أن بيانات الأكاديميات تُخزَّن خارج الإمارات، وخارج المملكة بالنسبة إلى الأكاديميات في المملكة العربية السعودية. ونعتمد في ذلك على الضمانات التالية: لدى قطر قانونها الخاص بحماية البيانات الشخصية؛ ويتضمّن عقدنا مع Google Cloud شروطاً لحماية البيانات تُلزم Google بعدم معالجة البيانات إلا وفق تعليماتنا وبالحفاظ على أمنها؛ وتُوجّهنا كل أكاديمية، في اتفاقيتها معنا، باستضافة بياناتها هناك.
42. **§10 International transfers** — EN: “Some sub-processors process limited data in other countries. For example, PostHog processes analytics event…”
   - AR: يعالج بعض المعالِجين الفرعيين بيانات محدودة في دول أخرى. فعلى سبيل المثال، تعالج PostHog أحداث التحليلات في الاتحاد الأوروبي؛ وعندما تفعّل الأكاديمية الذكاء الاصطناعي، تعالج Anthropic طلبات الذكاء الاصطناعي في الولايات المتحدة، أو تعالجها Amazon Bedrock في الاتحاد الأوروبي (السويد)؛ وتشغّل Stripe وCloudflare وResend وTwilio وUnifonic وExpo شبكات دولية.
43. **§10 International transfers** — EN: “We transfer personal data out of the UAE or Saudi Arabia only as the UAE PDPL and the Saudi PDPL allow: to …”
   - AR: لا ننقل البيانات الشخصية خارج الإمارات أو المملكة العربية السعودية إلا بما يسمح به قانون حماية البيانات الشخصية الإماراتي ونظام حماية البيانات الشخصية السعودي: إلى دولة تتمتع بمستوى حماية كافٍ، أو مع ضمانات مناسبة مثل البنود التعاقدية، أو بموجب استثناء آخر ينص عليه القانون.
44. **§11 How long we keep data** — EN: “analytics data, including session replay recordings: up to 14 months;”
   - AR: بيانات التحليلات، بما فيها تسجيلات إعادة عرض الجلسات: مدة أقصاها 14 شهراً؛
45. **§13 Personal data breaches** — EN: “If a breach affects academy data, we notify the academy without undue delay, and within 48 hours of becomin…”
   - AR: إذا أثّر خرق على بيانات الأكاديمية، فإننا نُخطر الأكاديمية دون تأخير غير مبرر، وخلال 48 ساعة من علمنا به، على النحو المبيّن في اتفاقية معالجة البيانات الخاصة بنا، ونساعدها في الوفاء بواجباتها.
46. **§14 Your rights and how to use them** — EN: “To use a right, write to privacy@academorix.com. For data an academy holds about you or your child, contact…”
   - AR: لممارسة أي حق، راسلنا على privacy@academorix.com. وفيما يخص البيانات التي تحتفظ بها الأكاديمية عنك أو عن طفلك، تواصل مع الأكاديمية أولاً؛ ويمكن لأولياء الأمور أيضاً إدارة الموافقات في تطبيق العائلة. وقد نطلب منك تأكيد هويتك. ويجوز لولي الأمر التصرف نيابةً عن طفله.
47. **§17 Contact** — EN: “Figentra Technologies FZ-LLC, a free zone limited liability company registered with the Ras Al Khaimah Econ…” (same sentence as an earlier item; same Arabic)
48. **§17 Contact** — EN: “Send privacy questions and requests to privacy@academorix.com. We have not appointed a data protection offi…”
   - AR: أرسل أسئلتك وطلباتك المتعلقة بالخصوصية إلى privacy@academorix.com. لم نعيّن مسؤولاً لحماية البيانات؛ ويصل هذا العنوان إلى الفريق المسؤول عن حماية البيانات. وللإبلاغ عن أي مشكلة أمنية، راسلنا على security@academorix.com.

### DPA (dpa.ar.md)

49. **Header** — EN: “Version 1.0 · Effective 1 December 2026” (same sentence as an earlier item; same Arabic)
50. **Header** — EN: “If a translation differs from the English version, the English version prevails.” (same sentence as an earlier item; same Arabic)
51. **Summary** — EN: “The data processing terms between Figentra Technologies FZ-LLC (processor), which operates Academorix, and …”
   - AR: شروط معالجة البيانات بين شركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م (المعالِج)، المشغّلة لـAcademorix، وأكاديميتك (المتحكّم).
52. **Short version** — EN: “Your academy is the controller of its data. Figentra Technologies FZ-LLC is the processor.”
   - AR: أكاديميتك هي المتحكّم في بياناتها، وشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م هي المعالِج.
53. **Short version** — EN: “Your data is hosted on Google Cloud in Doha, Qatar for now. We give you at least 14 days' written notice be…”
   - AR: تُستضاف بياناتك حالياً على Google Cloud في الدوحة، قطر. ونُقدّم لك إشعاراً كتابياً قبل 14 يوماً على الأقل من نقلها إلى منطقة أخرى.
54. **Short version** — EN: “We notify you of a personal data breach without undue delay, and within 48 hours of becoming aware of it.”
   - AR: نُخطرك بأي خرق للبيانات الشخصية دون تأخير غير مبرر، وخلال 48 ساعة من علمنا به.
55. **§1 Parties and scope** — EN: “This Data Processing Agreement (“DPA”) forms part of the Terms of service between the Academy and Figentra …”
   - AR: تُشكّل اتفاقية معالجة البيانات هذه (“الاتفاقية”) جزءاً من شروط الخدمة المبرمة بين الأكاديمية وشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م (“Figentra” أو “نحن”). Academorix علامة تجارية لشركة فيجينترا تكنولوجيز ش.م.ح-ذ.م.م، وهي شركة منطقة حرة ذات مسؤولية محدودة مسجّلة في رأس الخيمة، الإمارات العربية المتحدة. وترد بيانات الشركة في بند التواصل في نهاية هذه الوثيقة.
56. **§8 Data location and international transfers** — EN: “Customer Personal Data, including backups, is hosted on Google Cloud in Doha, Qatar (region me-central1). W…”
   - AR: تُستضاف البيانات الشخصية للعميل، بما فيها النسخ الاحتياطية، على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات العربية المتحدة (المنطقة me-central-1) عندما تصبح تلك البيئة جاهزة. وتُوجّهنا الأكاديمية باستضافة البيانات الشخصية للعميل في المنطقة الموضّحة في هذا البند.
57. **§8 Data location and international transfers** — EN: “We will give the Academy written notice at least 14 days before we move its Customer Personal Data to anoth…”
   - AR: سنُقدّم للأكاديمية إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل البيانات الشخصية للعميل الخاصة بها إلى منطقة استضافة أخرى، نُبيّن فيه المنطقة الجديدة والتاريخ المخطّط له. وبعد اكتمال النقل، نحذف النسخ المحفوظة في المنطقة السابقة، بما فيها النسخ الاحتياطية، خلال 90 يوماً، ونؤكد الحذف كتابياً عند الطلب.
58. **§10 Personal data breaches** — EN: “We will notify the Academy of a personal data breach affecting Customer Personal Data without undue delay, …”
   - AR: سنُخطر الأكاديمية بأي خرق للبيانات الشخصية يمس البيانات الشخصية للعميل دون تأخير غير مبرر، وفي جميع الأحوال خلال 48 ساعة من علمنا به.
59. **§14 Term, liability and precedence** — EN: “This DPA applies for as long as we process Customer Personal Data. Each party's total liability under this …”
   - AR: تسري هذه الاتفاقية طوال مدة معالجتنا للبيانات الشخصية للعميل. وتقتصر المسؤولية الإجمالية لكل طرف بموجب هذه الاتفاقية، وعن مخالفات قانون حماية البيانات فيما يتعلق بالبيانات الشخصية للعميل، على 50,000 AED، على النحو المبيّن في البند 16 من الشروط. ولا يسري هذا الحد على الاحتيال أو الإهمال الجسيم أو سوء السلوك المتعمّد أو الإخلال بالسرية، ولا على أي مسؤولية لا يُجيز القانون تقييدها. وفي حال تعارض هذه الاتفاقية مع الشروط في أي مسألة تتعلق بالبيانات الشخصية، تسود أحكام هذه الاتفاقية.
60. **§16 Annex B — Security measures** — EN: “automated backups, kept in the same hosting region, with restores rehearsed;”
   - AR: نسخ احتياطية آلية، تُحفظ في منطقة الاستضافة نفسها، مع إجراء تدريبات على الاستعادة؛
61. **§17 Annex C — Sub-processors** — EN: “Google Cloud — application hosting, databases, file storage and backups, in its Doha, Qatar region (me-cent…” (same sentence as an earlier item; same Arabic)
62. **§17 Annex C — Sub-processors** — EN: “Encore Cloud — provisions and deploys the application into our Google Cloud project and receives tracing me…” (same sentence as an earlier item; same Arabic)
63. **§17 Annex C — Sub-processors** — EN: “Amazon Web Services — our planned hosting in its UAE region (me-central-1). It receives academy data only a…” (same sentence as an earlier item; same Arabic)
64. **§17 Annex C — Sub-processors** — EN: “Stripe — card and other online payments: plan fees, and, for academies that switch on online payments, fami…” (same sentence as an earlier item; same Arabic)
65. **§17 Annex C — Sub-processors** — EN: “Twilio — delivery of SMS messages and sign-in verification codes.” (same sentence as an earlier item; same Arabic)
66. **§17 Annex C — Sub-processors** — EN: “Unifonic — delivery of SMS messages.” (same sentence as an earlier item; same Arabic)
67. **§17 Annex C — Sub-processors** — EN: “Cloudflare — hosting and delivery of our websites, protection against attacks, and routing of traffic to th…” (same sentence as an earlier item; same Arabic)
68. **§17 Annex C — Sub-processors** — EN: “Before we add or replace a sub-processor, we update this list and give the notice our DPA sets out.” (same sentence as an earlier item; same Arabic)
69. **§18 Contact** — EN: “Figentra Technologies FZ-LLC, a free zone limited liability company registered with the Ras Al Khaimah Econ…” (same sentence as an earlier item; same Arabic)
70. **§18 Contact** — EN: “Legal: legal@academorix.com. Data protection: privacy@academorix.com. Security reports: security@academorix…”
   - AR: الشؤون القانونية: legal@academorix.com. حماية البيانات: privacy@academorix.com. البلاغات الأمنية: security@academorix.com. لم نعيّن مسؤولاً لحماية البيانات.

## 9. Conflicts outside these documents, and owner or CTO actions before 1 December

Pages that are out of scope but now contradict the v1.0 documents:

| # | Where (`origin/main`) | Conflict | Action (owner or CTO) |
|---|---|---|---|
| X1 | Trust Center: `apps/web/lib/marketing/content/docs/land/trust.ts` (lines 86, 159, 215 to 217, 448 to 450, 795, 1065 to 1091, 1217) and `content/docs/safety.ts` (lines 85, 114) | Say academy data is stored in the UAE on AWS me-central-1. The Terms still point to the Trust Center for security measures and certifications. | Correct to Google Cloud Doha before 1 December. This is the most visible conflict. |
| X2 | Cookie policy (`legal.ts`, `COOKIES`) | Says "Figentra Technologies LLC" and "We use no advertising cookies", but the website can load Meta Pixel and Google Ads after an Advertising yes. | Update the entity and the advertising statement, and list the ad cookies. |
| X3 | Delete-account page (`legal.ts`, `DELETE_ACCOUNT`) | "Figentra Technologies LLC"; requests go to legal@ (privacy@ would match the new contacts). | Update the entity; choose the mailbox. |
| X4 | Legal index (`content/docs/pages.ts` and `ar/pages.ts` line 228) | "Each document is pending legal review" and "Figentra Technologies LLC". | Update. |
| X5 | `legal.ts` `legal()` | `seo.noIndex: true` and the "Pending legal review" box are built in code. | Remove when publishing (C2). |
| X6 | Russian copy (`content/ru/legal.ts`) | Not updated. | Translate or hide until done. |
| X7 | Pilot agreement v1.4 cl. 11.1 and 6.10 | Say the legal pages are "Pending legal review" and describe UAE hosting. The agreement prevails, so no harm, but the wording is now out of date. | Note for v1.5; no re-signing needed. |

Actions so that the v1.0 text is true on 1 December:

| # | Action | Why |
|---|---|---|
| A1 | Set data retention in GA4 and in PostHog (events and session replay) to 14 months or less. | Privacy §11 now promises up to 14 months (PH6). |
| A2 | Make sure privacy@academorix.com and security@academorix.com receive mail and someone reads them. | All three documents now send requests there. |
| A3 | Confirm the Google Cloud data processing terms are accepted for the production account. | Privacy §10 relies on them for the Qatar transfer. |
| A4 | Confirm whether Encore Cloud tracing in production records request or response bodies. If it does, Encore Cloud receives academy data and the line "It stores no academy data" is wrong. | Decision 2 wording rests on this. |
| A5 | Confirm where Chatwoot, Twenty and GlitchTip actually run. | If they run on an outside cloud, that cloud processes our support and CRM data. |
| A6 | Confirm Twilio and Unifonic are the SMS routes in production. | Listed as sub-processors from code. |
| A7 | Confirm whether Google Wallet or Apple Wallet passes are on in production. | Not verified; add to the list if on. |
| A8 | Keep file scanning off in production, or list AWS GuardDuty first. | Section 7.3. |

## 10. For counsel later

Numbered for when a lawyer is engaged. None of these is answered in the documents; each is a point where the law
decides.

1. **Hosting in Qatar.** Whether hosting UAE and Saudi academies' data (children's, medical and safeguarding data
   included) in Qatar is a permitted transfer under the UAE PDPL and the Saudi PDPL transfer regulations, and whether
   the safeguards stated in Privacy §10 (Qatar's own law, the Google Cloud contract, the academy's instruction in DPA §8)
   are enough, or whether consent, a transfer assessment or registration is needed.
2. **Health data kept in the UAE.** Whether any UAE rule requiring health information to stay in the country applies
   to an academy's medical cards while they are hosted in Doha.
3. **Which data protection law applies** to a RAKEZ free zone company, and to academies in Saudi Arabia.
4. **Liability caps.** Whether the caps in Terms §16 and DPA §14 hold under UAE law; whether "fees paid in the 12 months
   before the claim" works as written; and the two choices made in drafting: unpaid fees outside the cap, the IP
   indemnity inside it (PH5).
5. **Uncapped items.** Whether leaving confidentiality uncapped is wise for Figentra, and whether "gross negligence" is
   the right term under UAE law.
6. **Governing law and forum.** RAK courts with exclusive jurisdiction (Terms §20), compared with RAKEZ arbitration or
   another forum, and enforcement against academies in Saudi Arabia.
7. **English prevails.** Whether a UAE court will honour "the English version prevails", and whether an Arabic version
   must be signed or filed.
8. **Click-through acceptance** of the Terms and DPA, and electronic notices.
9. **48-hour breach notice.** Whether it fits the academy's own notice duties to the UAE Data Office and to SDAIA (the
   Saudi 72-hour rule is quoted in Privacy §13 and DPA §10).
10. **Advertising measurement.** Whether sending a hashed email to Meta and Google counts as "sharing" or "selling"
    under the laws that apply, given "We do not sell personal data", and whether the consent wording is enough.
11. **Encore Cloud** as a processor if traces carry request data (A4).
12. **Statutes named in the text:** UAE Federal Decree-Law No. 45 of 2021, Federal Law No. 15 of 2020, Federal
    Decree-Law No. 46 of 2021, and the Saudi PDPL (Royal Decree No. M/19 of 1443H). Kept from origin/main, not
    re-checked by me.
13. **Data protection officer.** Whether one must be appointed, given children's and sensitive data at scale.
14. **Children.** The age at which a young person can manage their own data, and guardian consent rules (Privacy §6).
15. **Sign-in providers.** Whether the Privacy policy must name Google, Apple, Microsoft and UAE PASS sign-in.
16. **Sub-processor locations.** Stripe, Resend, Twilio, Unifonic, Expo, Cloudflare, Footbar and Better Stack have no
    stated processing location; the transfer disclosures may need them.
17. **Arabic legal name and address** against the RAKEZ registration in Arabic.

## 11. Company name change, 25 November 2026 (ACA-2113)

Owner decision: the company is **Figentra Technologies LLC**, with no licence details until the new licence is issued.
Everything in sections 1 to 10 above that names "Figentra Technologies FZ-LLC", the RAKEZ registration, licence number
47034892 or the Al Hulaila registered address describes the text as first drafted and is kept as the record of that draft.
The three documents now read as follows, in English and Arabic:

- The name is **Figentra Technologies LLC** everywhere it appears (titles, summaries, short versions, clauses and the
  Contact clause). The Arabic text uses the Latin name, as the site does, until the Arabic name is fixed with the new
  licence.
- "a free zone limited liability company registered in Ras Al Khaimah" is now "a limited liability company in the United
  Arab Emirates" (Terms about, Privacy about, DPA about).
- The Contact clause names the company only: "Figentra Technologies LLC, a limited liability company in the United Arab
  Emirates." The RAKEZ line, the licence number and the registered address are removed, and are added back from
  `COMPANY_FACTS` (`@academorix/domain`) when the new licence is issued.
- **Not changed:** the governing law and courts (the Emirate of Ras Al Khaimah, Terms clause 20 and the short version).
  That is a legal choice, not a company detail; counsel to confirm it still stands with the new licence (section 10).

## 12. Sub-processor list completed against the store privacy answers, 25 November 2026 (ACA-2113)

Head of Engineering order: the sub-processor list (Privacy section 8, DPA Annex C, the Trust page table) must match the
processors named in the store privacy answers (`apps/mobile/store/APP-PRIVACY.md`, `PLAY-CONSOLE.md`). Added, in
English and Arabic and in every translated dictionary:

- **Sentry**: crash and error reports from the apps and websites, no names, email addresses or academy records; one Sentry
  organisation in the EU (ADR 0008, amendment of 18 October 2026). Replaced by the self-hosted GlitchTip when the DSNs are
  swapped (`docs/runbooks/glitchtip-errors.md`); the list is updated then.
- **Google (Firebase Cloud Messaging)**: Android push through Expo; receives the device token and the notification text
  (`PLAY-CONSOLE.md`: FCM token).
- **Apple (Apple Push Notification service)**: iOS push through Expo; the APNs token is declared as a device identifier in
  `APP-PRIVACY.md`.

Already listed and unchanged: PostHog, Stripe, Twilio, Resend, Expo, Footbar, Cloudflare, Encore Cloud, Google Cloud.

- **Intercom is not added.** The store privacy answers do not name it, the owner ruled it is never a sub-processor of ours
  (`provider-catalogue.ts`) and ADR 0055 removes it in favour of the self-hosted Chatwoot. If the 1.1.0 production build
  includes the Intercom Messenger (EAS variables `EXPO_PUBLIC_INTERCOM_*` set), then both the store labels and this list
  are incomplete and must name it: open question for the owner.
- The new processors' processing locations (Google, Apple) are not stated, as for the others in section 10, item 16.
- Adding processors to DPA Annex C starts the 30-day notice to academies (DPA section 7): owner or ops to send.

## 13. Legal name back to the registered entity, 28 November 2026 (ACA-2547, ACA-2113)

Owner decision (28 Nov 2026, through the CTO, logged on FIG-88; it supersedes section 11's name until the new licence
is issued): the legal name everywhere is **Figentra Technologies FZ-LLC**, the only registered entity. "Figentra
Technologies LLC" does not exist yet (the LLC conversion is pending, ACA-2113), so the text no longer names it.

- Every "Figentra Technologies LLC" in the three documents, English and Arabic (titles, summaries, short versions,
  clauses and the Contact clause), now reads **Figentra Technologies FZ-LLC**. The Arabic text keeps the name in Latin
  letters, as the site does.
- **Not changed:** no licence number, issuing authority or registered address returns (section 11 still holds for
  them); "a limited liability company in the United Arab Emirates" stays; the governing law and courts stay as in
  section 11.
- The name comes from one constant, `LEGAL_FORM` in `@academorix/domain` `COMPANY_FACTS` ("LLC conversion pending
  (ACA-2113); switch when the new licence is issued"). SHA256SUMS, the generated modules and the hashes an academy
  accepts (`LEGAL_DOCUMENTS` in `packages/academorix/domain/src/requirements.ts`) are updated with this change. The
  version stays 1.0, effective 1 December 2026.
