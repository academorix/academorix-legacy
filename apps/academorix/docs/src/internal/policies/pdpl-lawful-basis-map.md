# PDPL lawful-basis map: one row per processing purpose (DRAFT, ACA-2565)

Status: **DRAFT for counsel. Counsel signs (section 7). Not signed, not legal advice, not published.** Prepared on
1 Dec 2026 for ACA-2565 (Legal v2.2 item L02: UAE PDPL, Federal Decree-Law No. 45 of 2021). No lawyer has reviewed it.
Every basis below is a **proposal** for counsel to confirm or replace; nothing here changes a published legal text, a
consent wording or a product behaviour. Counsel's sign-off is an outside-party step.

The gap it closes: the legal pack had a duty-by-duty PDPL mapping (DPA v1.1 Annex D) but no map **per purpose** of the
lawful basis, the controller or processor role, the transfer, the special-category data and what the data protection
officer (DPO) must decide. This file is that map, built only from documents already in the repository:

- `apps/academorix/docs/src/internal/policies/dpa-v1.1-draft.md`, section 3 (Annex D, the duty-by-duty mapping and
  the article numbers this file reuses);
- `apps/academorix/docs/src/internal/policies/dpia-pilot-child-data.md` (roles, the processing table, the core basis,
  hosting and transfers, open DPO items);
- `apps/academorix/docs/src/internal/policies/processor-register.md` and `sub-processors.md` (who receives what, where);
- the other DPIAs and addenda in this folder, each named in the row it feeds;
- legal v2.2 (`legal/v2.2/privacy.en.md` §1, §3, §8; `legal/v2.2/dpa.en.md`), the approved texts pending release;
- the PII table in the root `AGENTS.md`.

Where those documents disagree, the row says so and section 5 lists it; this file does not settle the disagreement.

## 1. How to read the map

**Laws.** UAE: Federal Decree-Law No. 45 of 2021 ("UAE PDPL"); its executive regulations were not issued when DPA v1.1
was drafted, and counsel checks whether they are now. KSA: the Personal Data Protection Law (Royal Decree M/19 of 1443H,
as amended), its Implementing Regulation and the Regulation on Personal Data Transfer outside the Kingdom ("KSA PDPL"),
for any Saudi academy. Academies in the DIFC or ADGM fall under those jurisdictions' own data protection laws, which this map does not
cover. Article numbers are the ones DPA v1.1 Annex D uses; **counsel confirms each against the official text**.

**Bases used in the map** (short names in the "Basis" column):

| Short name | UAE PDPL (to confirm) | KSA PDPL (to confirm) |
| --- | --- | --- |
| Consent | Art. 4 and Art. 6 (conditions of valid consent; a guardian's for a child) | Art. 5 and Art. 6; guardian's consent under the Implementing Regulation |
| Contract | Art. 4, the case where processing is needed to perform or enter a contract with the data subject | Art. 6, processing needed for an agreement the data subject is party to |
| Legal obligation | Art. 4, the case where processing is needed to meet an obligation under the law of the State | Art. 6, a legal duty |
| Vital interests | Art. 4, the case where processing is needed to protect the data subject's interests | Art. 6, the data subject's vital interests |
| Health purposes | Art. 4, the medical and public-health cases | Art. 26 (health data) and the Implementing Regulation |
| Legal claims | Art. 4, the case where processing is needed to establish, exercise or defend rights | Art. 6 (where provided) |
| Legitimate interest | **No general legitimate-interest case is assumed in the UAE PDPL** (legal v2.2 Privacy §3 says the same). A row that relies on it needs another UAE basis | Available in the amended KSA PDPL for non-sensitive data only (counsel confirms) |

**Roles.** As DPA §2 and `dpia-pilot-child-data.md` §2 set out: for academy-directed records of athletes, guardians
and staff, **the academy is the controller and Figentra Technologies FZ-LLC (operating Academorix) is the processor**;
providers are sub-processors. Legal v2.2 Privacy §1 adds that Figentra is a controller for its own website, business
contacts, account administration, security and other purposes it determines. The rows mark each purpose
**A** (academy controller, Figentra processor), **F** (Figentra controller), **T** (a third party is a separate
controller) or **Open** (counsel decides; FIG-81 tracks the role question).

**Hosting.** Every row's stored data stays in the hosting region unless the "Transfer" column says otherwise. DPA v1.1
§8 and legal v2.2 Privacy §8 state Doha, Qatar (Google Cloud `me-central1`) with a move to AWS UAE (`me-central-1`)
planned; the processor register already lists the AWS UAE cell as where the academy's data lives. For a UAE or KSA
academy, storage in Qatar is itself a cross-border transfer (UAE PDPL Art. 22 and 23; KSA PDPL Art. 29), so **row H**
applies to every academy row and is not repeated.

**Special category.** "Yes" means sensitive data under UAE PDPL Art. 1 and 7 / KSA PDPL Art. 1 and 26 (health, and
safeguarding where it touches health and family); "adjacent" means the product treats it with the same care without
classing it as sensitive (for example, movement and workload data).

## 2. The hosting row

| # | Purpose | Basis | Role | Transfer | Special category | DPO note | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| H | Hosting, databases, file storage and backups for every academy (all Customer Personal Data, backups 30 daily copies, 7 days of point-in-time recovery) | The academy's documented instruction (DPA §8) under the contract with the academy | A; Google Cloud (and AWS after the move) sub-processor | Doha, Qatar today: a transfer for a UAE or KSA academy. Basis proposed: the academy's instruction and signed hosting acknowledgement (pilot agreement 6.11) plus the provider's data processing terms; Qatar's Law No. 13 of 2016 may also apply | All special-category data of the platform sits here | Confirm the transfer basis per country (UAE Art. 22 or 23; KSA Art. 29 and whether a transfer risk assessment is needed before the first KSA academy). Confirm which hosting text applies when the map is signed (Doha in DPA and Privacy; AWS UAE in the register) | DPA v1.1 §8, §11; `dpia-pilot-child-data.md` §6, R6; `processor-register.md` |

## 3. Purposes the academy controls (Figentra as processor)

| # | Purpose | Basis | Role | Transfer | Special category | DPO note | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | Running the academy's programmes: athlete, guardian and staff records, teams, schedules, attendance, progress, goals, awards, preset character avatars | Contract (with the family; the guardian contracts for a child; an adult athlete for themself) | A | Row H only | No | Confirm Contract covers a child's record when the guardian is the contracting party, and the under-13 conditions of legal v2.2 Privacy §4 | `dpia-pilot-child-data.md` §3, §4 |
| A2 | Registration and the academy's own registration form (answers checked against the form version) | Contract (steps before entering a contract, at the guardian's request) | A | Row H only | Possible, if an academy's form asks a health question | Confirm whether an academy's custom form may ask health questions at all, and if so on which basis (Consent, explicit) | Root `AGENTS.md` PII row (spec 056 §15, ADR 0027) |
| A3 | Emergency medical card (allergies, conditions, medication, emergency contacts) shown to the on-duty coach from 30 minutes before to 30 minutes after a session | Consent of the guardian for medical sharing (adult athlete: their own); Vital interests in an emergency | A | Row H only; never to AI, analytics or notifications | **Yes** (health) | Choose the primary basis: Consent (as the DPIA records), or Health purposes / Vital interests with consent kept for the sharing with coaches. Withdrawal of consent must not remove emergency information a coach needs in an emergency without counsel's view | `dpia-pilot-child-data.md` §3, §4, R2; DPA v1.1 Annex D |
| A4 | Medical profile, clinical notes, clearances and injuries (medical staff; coaches see status words only) | Health purposes; Consent of the guardian for sharing beyond medical staff | A | Row H only (own database) | **Yes** (health) | Confirm the basis for keeping clinical notes, injuries and clearances under the recorded legal hold (`LEGAL_HOLD_CLINICAL`) after an adult athlete's account is erased (owner decision of 21 Nov 2026): Legal obligation or Legal claims | `dpia-pilot-child-data.md` §5; root `AGENTS.md` PII rows (medical) |
| A5 | Pickup people, their photos and one-time pickup codes; release by the on-duty coach | Contract (child safety in the service), at the guardian's instruction; Vital interests | A | Row H only; photos in the private `care-files` bucket | **Yes** (as classed in `AGENTS.md`: family relationships and photos) | Confirm whether a pickup photo is sensitive data under the PDPL (no face recognition is done) and the basis for an adult who is not a member being recorded by the guardian | `dpia-pilot-child-data.md` §3, R4 |
| A6 | Safeguarding cases (DSL rota only; the raiser cannot read it back) | Legal obligation (the academy's child-protection duties) and Vital interests; consent is not sought, as it could defeat the purpose | A | Row H only; never in AI, analytics or notifications | **Yes** | Name the child-protection statute per country that founds the Legal obligation; confirm retention (until 25, or 7 years after the case closes, whichever is later) and that the family access log may omit safeguarding reads | `dpia-pilot-child-data.md` §3, §7, R3; `tenant-erasure.md` |
| A7 | Incident and injury reports, return-to-play | Legal obligation (duty of care, insurance and reporting duties) and Health purposes; guardian sign-off | A | Row H only | **Yes** (health) | Confirm the Legal obligation per country and the retention | Root `AGENTS.md` PII row (incidents) |
| A8 | Consent Centre records, legal acceptance records and the family access log ("who viewed my child's data") | Legal obligation (accountability: showing consent was given and who read special-category data) | A | Row H only | No (the log points at special-category reads) | Confirm retention "as needed to demonstrate lawful processing" (legal v2.2 Privacy §9) is specific enough | `dpia-pilot-child-data.md` §4; legal v2.2 Privacy §9 |
| A9 | Fees, invoices, manual payment records and the ledger | Contract; Legal obligation for keeping financial records (5 years from the end of the VAT period) | A | Row H only | No | — | `dpia-pilot-child-data.md` §3, §7 |
| A10 | Online payments, pay links, packs and credits (off in the pilot) | Contract | A; Stripe sub-processor (card data in Stripe Checkout only) | Stripe: global | No | Confirm the transfer basis for Stripe (UAE Art. 23, contract necessity, is the likely one) | `processor-register.md` (Stripe); `dpia-pilot-child-data.md` §1 |
| A11 | Saudi e-invoicing (off by default) | Legal obligation (KSA tax law) | A | ZATCA, Saudi Arabia: a disclosure to an authority, not a sub-processor | No | Confirm ZATCA is a recipient under a legal duty and not a sub-processor | `processor-register.md` (ZATCA) |
| A12 | Notices and notifications to families and staff (in-app, push, email, SMS) | Contract | A; Resend, Expo (APNs, FCM), Twilio, Unifonic sub-processors | Resend, Expo, Twilio: United States; Unifonic: Saudi Arabia; Amazon SES (alternative): AWS UAE | No; a title may name a child; safeguarding notices name no child | Confirm the transfer basis for the US providers (titles may carry a child's first name) | `processor-register.md`; root `AGENTS.md` PII row (notifications) |
| A13 | Two-way messaging (off in the pilot): thread bodies, attachments, read marks, reports; a guardian copied on every staff to under-18 thread | Contract; Legal obligation for keeping bodies as safeguarding evidence (7 years with a minor, 2 years for adults) | A | Row H only | Possible (a message may mention health) | Confirm the retention basis (the bodies are kept even when a family hides a thread) and the DSL's restricted oversight read (`messages.oversee`) | Root `AGENTS.md` PII row (messages); `dpia-pilot-child-data.md` §7 |
| A14 | Documents and e-signatures (identity document numbers masked to the last 4; signatures immutable; device hint hashed) | Contract; Legal obligation where an academy must hold an identity document | A | Row H only | No | Confirm the basis for keeping a full identity number server-side when every read is masked | Root `AGENTS.md` PII rows (documents, e-signatures, identity documents) |
| A15 | Academorix AI: drafts, answers and summaries for staff and families (children's first names, ages, teams, attendance, balances; never medical, safeguarding, incident or message text; no under-18 user) | Consent at three levels: the academy's switch and accepted AI notice, and the child's AI consent from a guardian (adult: their own) | A; Amazon Bedrock and Anthropic sub-processors | Bedrock in the EU (default); Anthropic, United States, when the academy chooses it or for web search. Storage does not move. Basis options for counsel: adequacy, safeguards (provider DPAs), contract necessity, explicit consent | No by design (excluded fields) | Choose the transfer basis for the EU and the US per country; KSA transfer risk assessment; Anthropic declined zero data retention on 30 Nov 2026 (standard API retention applies); confirm Figentra's role for AI outputs (briefs, summaries) | `dpia-ai-agent-addendum.md`; `dpia-ai-us-inference-addendum-2026-11-25.md` §6; `processor-register.md` |
| A16 | AI surface: a person's own outside assistant (connector), and chat channels (WhatsApp, Telegram, Apple Messages for Business, email) to the Academorix Assistant | Consent per person and per channel, with the academy's switch | Open: a user-directed disclosure or a transfer by Figentra (counsel question 1 of the addendum) | Meta, Telegram, the Apple messaging service provider and the mail providers: regions **to confirm**; outside assistants: anywhere | No by design (denylist over every row) | Decide whether a guardian's own connection is a disclosure the person directs or a transfer by Figentra; the transfer basis for message text leaving the hosting region | `dpia-ai-surface-addendum-2026-11-29.md` §14, questions 1 to 3; `sub-processors.md` |
| A17 | Video analysis: match and trial video, shirt numbers, tracks, events; skills challenges | Consent of its own kind ("Video analysis", and `skills_challenges`), separate from photo, video and AI consent; the guardian for a child, the athlete from 18 | A | Doha only by ADR 0073 (CPU job). A GPU job in the EU on a face-blurred copy only after `video.privacy.gpuTransferAssessed` is signed (off everywhere) | Adjacent (movement and workload) | Confirm the transfer basis before the GPU switch; reconcile the texts (section 5, item 3) | `dpia-video-analysis.md` (overview, §17a, §17b) |
| A18 | Venue recorder: recording sessions at a venue, with a server-side consent gate | Consent (a child: a guardian's video yes plus the first-use family consent; an adult: their own) | A; the venue keeps its own CCTV as its own controller (T) | Row H only | Adjacent | Confirm that a player without video analysis consent may be recorded (but never measured or named) on the basis of the video consent alone | `dpia-venue-recorder-addendum-2026-11-29.md` §3, §4 |
| A19 | Season-in-review reel, live scoreboard link, reception screen | Consent of the guardian against versioned words (`SEASON_REEL_CONSENT_TEXT_VERSION`), recorded append-only | A | Row H only | No | — (agreed under the owner's 28 Nov decision) | `dpia-season-reel-scoreboard-2026-11-29.md` |
| A20 | Academy community: posts, photos, video (clips, live, replays), comments, reactions, reports | Consent: every linked guardian's photo consent for media showing an athlete, and an explicit Video yes for video; Marketing yes as well for the academy's public social channels. Text-only posts: **legitimate interest** of the academy | A; Cloudflare Stream sub-processor for video | Cloudflare Stream: global | No (images of children; health is not posted by design) | **UAE: replace legitimate interest for text-only posts** (Contract with the members of the community is a candidate) | `dpia-academy-community.md` |
| A21 | Showcase: collages and photo sets of the academy's season in its community | **Legitimate interest** of the academy, bounded by photo, Video and Marketing consents | A; no new processor | Row H only (rendered on our own workers) | No | **UAE: name a basis other than legitimate interest** (Consent already gates each photo; counsel says whether that consent is the basis) | `dpia-showcase-addendum.md` |
| A22 | Stylised player avatars made from a consented photo (no real provider yet) | Consent of the guardian (adult athlete: their own) | A | None today (local fake provider); a real provider needs this map updated and the DPIA signed | No (never a photoreal likeness; no biometrics) | Confirm the basis and transfer before any provider is wired | `dpia-stylised-avatars.md`; root `AGENTS.md` PII row |
| A23 | Footbar wearables: session data from a player's wearable, and card suggestions from measured data | Consent of the guardian ("Share Footbar data with <academy>"); the basis for an adult athlete is **to confirm** | A, with Footbar as sub-processor; **Open** whether Footbar is also a separate controller for data in its own app (T) | Footbar: EU | Adjacent (physical performance and workload of a child, treated like health data) | Confirm consent is the right basis for a child's performance data; Footbar's role; the transfer basis | `dpia-footbar-minors.md` questions 1 to 5 |
| A24 | Staff and workforce: credentials (last 4 of a reference), shift handover notes, training hours, mileage claims, expenses, payroll, bank details (WPS) | Contract (employment); Legal obligation (wage protection and pay records) | A | Row H only; bank details leave only in a bank or WPS export the academy runs | No; a handover note may not name a child's health (refused by the server) | Confirm the employment basis covers staff of an academy using Academorix, and the WPS export as the academy's own disclosure | `dpia-shift-handover-claims-2026-11-29.md`; root `AGENTS.md` PII rows (staff bank details, expenses) |
| A25 | Desktop app and launcher (check-in station) | Contract with the academy | A | Row H only; device data stays on the device | No | — (agreed, signed 29 Nov 2026) | `dpia-desktop-launcher.md` |
| A26 | The academy's marketing campaigns to its families (consent ledger, sends) | Consent: an opt-in in both layers; guardians and adult athletes only, never a minor | A | Email and SMS providers as in A12 | No | — | Root `AGENTS.md` PII row (marketing, spec 048) |
| A27 | Meta ad-account connector and Boost (the academy's own ads) | **Legitimate interest** of the academy in promoting itself; the own-channel part keeps the campaign consent | A; Meta Platforms Ireland as a separate controller of the academy's own ad account (T) | Meta: per the academy's own agreement with Meta | No | **UAE: name a basis other than legitimate interest** for the ads part; confirm the academy-to-Meta disclosure is the academy's own | `dpia-meta-ads-boost.md` |
| A28 | Brand import from the academy's public website (context.dev) | **Legitimate interest** of the academy (its own branding) | A; context.dev sub-processor (not yet in the public list) | Region not yet confirmed | No (no personal data expected) | If no personal data is processed, the PDPL may not apply; confirm before the flag goes on | `dpia-brand-import-context-dev.md` |
| A29 | Bot check on the academy's website forms | **Legitimate interest** (keeping forms free of abuse); first-party check by default; Cloudflare Turnstile only as an opt-in exception after counsel | A; Cloudflare sub-processor when Turnstile is on | Turnstile: Cloudflare's network, metadata in the US and Europe | No (visitors may include children) | **UAE: name a basis other than legitimate interest**; confirm the transfer basis before Ops allows Turnstile | `dpia-sites-forms-bot-check.md`; `dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md` |
| A30 | Outgoing webhooks and Zapier to the academy's own tools; calendar push (Google, Outlook) for staff | The academy's instruction (Contract); for a staff calendar, the staff member's own choice | A; the academy's endpoint is the academy's own (no sub-processor) | The academy's endpoint, anywhere; Google and Microsoft: regions not yet confirmed | Possible (whatever event payloads the academy subscribes to) | Confirm that a disclosure the academy directs to its own endpoint is the academy's transfer, not Figentra's | `processor-register.md` |
| A31 | Organizations: roll-up figures across academies in reach (counts and integer amounts; safeguarding as a count of alerts) | Contract with the organization and its academies | A (each academy), with the organization's owners and admins as recipients | Row H only | No (a count only) | Confirm the small-number risk is covered (no figure that points at a child) | Root `AGENTS.md` PII row (organizations) |
| A32 | Support access to an academy (time-bound grants, every request logged) | The academy's instruction (Contract; the grant is given by the academy) | A | Row H only; the support desk runs on Zoho Desk | Redacted special-category routes without `audit.reveal_special` | Add the support desk provider to the register (section 5, item 5) | Root `AGENTS.md` PII row (support access, spec 046); `sub-processors.md` (Intercom declined) |
| A33 | Oversight: figures to a licensing authority, and a named record on an approved request | **Placeholder, per authority:** the authority's statutory supervision; the academy's Legal obligation to report aggregated figures; for a named record, the requester's stated basis and the academy's decision | T (the authority is controller for its own store); Figentra processor for the authority | Same regional cell (no live query into an academy) | Possible (incident data in aggregate) | Set the basis with each authority before any real official signs in; aggregate use of incident data has no basis written yet | `dpia-oversight.md` |

## 4. Purposes Figentra controls

| # | Purpose | Basis | Role | Transfer | Special category | DPO note | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | Member accounts, sign-in, sessions, passkeys, second factor, sign-in history; password breach check (Have I Been Pwned, first 5 characters of a hash); Google, Apple, Microsoft and UAE PASS sign-in; member profile (preferred name, verified phone) | Contract with the member (terms of use); Legal obligation for security of processing (UAE Art. 20; KSA Art. 19) | F (legal v2.2 Privacy §1: account administration and security); **Open** where the account exists only to reach an academy's records | UAE PASS: UAE; Google, Apple, Microsoft: not yet confirmed | No | Confirm Figentra's controller role for accounts against DPA §2; whether DPA Annex C and Privacy must name the sign-in providers (`legal/v1.0/CHANGES.md` §10, item 15) | `processor-register.md` (UAE PASS); legal v2.2 Privacy §1 |
| F2 | Audit log and security events (actor, masked diffs, salted hashes of IP and user agent; reveals logged) | Legal obligation (security and accountability) | Open: F for platform security; A for the academy's own audit of its records | Row H only | Masked unless revealed with a reason | Confirm the role split and the retention (`retention.audit.years`, security events 2 years) | `dpia-pilot-child-data.md` §3, §7 |
| F3 | Crash and error reports (Sentry) | Security of the service: **legitimate interest** as described today | F | Sentry: EU | No (no user, IP, screenshot or replay) | If no personal data is sent, confirm the PDPL does not apply; else **UAE: a basis other than legitimate interest** | Root `AGENTS.md` PII row (crash reports); `processor-register.md` |
| F4 | Bot protection and script monitoring on our own hosts (Cloudflare Turnstile on sign-up, sign-in link, public help chat; Page Shield on `academorix.online`) | Security of the service; described as legitimate interest | F for our own hosts; **Open** for the landing and Help Centre (FIG-81) | Cloudflare: metadata in the US and Europe | No | Confirm the UAE basis (no general legitimate interest) and the transfer basis; page paths may carry record ids before Page Shield goes on `academorix.com` | `dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md` questions 3 to 5; `processor-register.md` |
| F5 | Website, Help Centre and public AI help chat (Help Centre Assistant) | Contract (answering the visitor's request); strictly necessary cookies only without consent | F (**Open**, FIG-81) | AI providers as in A15 for the public assistant | No | Confirm the controller for the public assistant and that no child's data is expected there | `dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md` §1; legal v2.2 Privacy §1 |
| F6 | Website and product analytics (GA4 on the landing; PostHog in the console and apps) | Consent (analytics consent per member, `privacy.analytics`; before sign-in the device's choice) | F | GA4: United States; PostHog: EU | No (catalogued props only, ids redacted, replay off on medical and safeguarding routes) | Confirm whether pseudonymous analytics ids are personal data under the PDPL | Root `AGENTS.md` PII rows (analytics, analytics consent); `posthog-after-consent-note-2026-11-28.md` |
| F7 | Advertising conversions for self-serve academy sign-ups (Meta CAPI, GA4 Measurement Protocol, Google Ads offline conversions) | Consent (the visitor's Advertising yes) | F; Meta and Google may act as separate controllers (T) | Meta, Google: US or not yet confirmed | No (founder email as SHA-256 only) | Confirm a hashed email is personal data and the transfer basis | Root `AGENTS.md` PII row (ad conversions); `processor-register.md` |
| F8 | Sales pipeline: demo and DPA requests (Twenty CRM, self-hosted) | Contract (steps before a contract, at the requester's request) | F | AWS UAE cell | No | — | `processor-register.md` (Twenty CRM) |
| F9 | Academy subscriptions and Figentra's own billing (Stripe Billing) | Contract with the academy; Legal obligation (tax records) | F | Stripe: global | No | Confirm the transfer basis for Stripe | `processor-register.md` (Stripe) |
| F10 | Identity checks of an academy and its founder (Didit KYC and KYB; Amazon Textract) | Legal obligation (if a check is required by law) or Contract; **Open** | Open (F for checking our own customer; A if an academy checks its members) | Didit: EU; Textract: EU (`eu-west-1`) | Possible (a selfie; biometric if matched) | Confirm the basis and whether the selfie match is biometric (sensitive) processing | `processor-register.md`; `apps/academorix/docs/src/internal/integrations/identity-verification-kyc-kyb.md` |
| F11 | Data subject requests, account erasure and the member's own data export | Legal obligation (UAE Art. 13 to 19; KSA Art. 4) | F for a member's own Figentra account; A for academy records (Figentra assists, DPA §9) | Row H only | As the request | — | DPA v1.1 Annex D; legal v2.2 Privacy §11 |

## 5. Findings for counsel (the map does not settle them)

1. **Legitimate interest in the UAE.** Rows A20 (text-only posts), A21, A27, A28, A29, F3 and F4 rely on legitimate
   interest, as their DPIAs were written. Legal v2.2 Privacy §3 already says a general legitimate-interest claim is not
   assumed everywhere. Counsel names a UAE basis for each, or confirms the processing is outside the PDPL.
2. **Transfer bases are open for every flow out of the hosting region:** Qatar storage (row H), AI in the EU and the
   US (A15, F5), chat channels (A16), Cloudflare (A20, A29, F4), US notification providers (A12), Footbar (A23),
   Stripe (A10, F9), analytics and ads (F6, F7), identity checks (F10). For a KSA academy, also whether a transfer risk
   assessment is needed first.
3. **The texts disagree on where some processing happens.** Bedrock: `eu-north-1` (Stockholm) in the processor
   register and the AI inference addendum, Ireland in legal v2.2 Privacy §8 and DPA, "Ireland (Stockholm in the code
   today)" in the AI surface addendum. Video analysis: Doha only (ADR 0073, `dpia-video-analysis.md`) against "the
   Netherlands (Google Cloud)" in legal v2.2 Privacy §8. Hosting: Doha in DPA v1.1 §8 and Privacy §8, the AWS UAE cell
   in the processor register. The signed map should name one location per row.
4. **Zero data retention at Anthropic** was declined on 30 Nov 2026 (processor register); `dpia-pilot-child-data.md`
   §6 and open item 3 still say it was requested.
5. **Support desk.** Intercom was declined (`sub-processors.md`), and support runs on Zoho Desk, which is not in the
   processor register; the root `AGENTS.md` support row still names Intercom.
6. **Roles still open (FIG-81):** the public landing and Help Centre, the AI surface's outside assistants (A16),
   Footbar (A23), identity checks (F10), and whether the entity's new licence (ACA-2113) changes the applicable law.

## 6. Data protection officer

No DPO is appointed today (DPA Contact; legal v2.2). UAE PDPL Art. 10 and the KSA Implementing Regulation may require
one where sensitive data is processed as a core activity, which includes children's health and safeguarding data here
(rows A3 to A7). The pilot assessment recommends appointing one before the first KSA academy
(`dpia-pilot-child-data.md` §9, item 2). The held wording for the appointment is
`legal/drafts/dpo-appointment-aca-2014.md`; it ships only when the DPO service engagement (FIG-84) is signed. Whether
Figentra, as processor, must register on SDAIA's national data governance platform for KSA academies is still open
(DPA v1.1 Annex D).

## 7. Sign-off

Counsel reviews each row, replaces any proposed basis, and signs. This map takes effect only through a later legal
version or an updated DPIA that cites it; signing it changes no published text by itself.

| Role | Name | Decision | Date | Signature |
| --- | --- | --- | --- | --- |
| Counsel | | Approved / approved with changes / not approved | | |
| DPO (when appointed) | | | | |
| Owner | | | | |
