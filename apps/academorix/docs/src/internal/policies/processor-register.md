# Sub-processors and outside services

Every outside service that receives, or can receive, an academy's or a member's data. This file is the readable copy of
`PROCESSOR_CATALOGUE` in `packages/academorix/domain/src/processors.ts`, which is the single source (the Data
residency page and /trust read it). `processors-register.test.ts` fails when this table and the catalogue differ:
change the catalogue first, then this table, in the same commit.

The list we publish to academies and families is DPA v1.0 Annex C and Privacy §8 (`apps/academorix/docs/src/internal/policies/legal/v1.0/`, English and
Arabic). A row here that is not in those texts is not a published sub-processor until legal adds it, with the notice
the DPA sets out (§7). Services that were looked at and receive nothing are in `NOT_PROCESSORS` in the same file.
The draft list for DPA v1.1 Annex C (ACA-105, for the DPO's review) is a separate file,
`apps/academorix/docs/src/internal/policies/sub-processors.md`.

## UAE PASS

UAE PASS is the UAE's national digital identity, run by the UAE government (onboarding through the Digital Dubai
Authority, `apps/academorix/docs/src/internal/integrations/uae-pass-onboarding.md`). Academorix uses it as a sign-in provider (ADR 0011,
`services/platform/identity/uae-pass.ts`):

- **Purpose:** sign in, or link an existing account, with UAE PASS, and record a verified name for UAE residents.
- **Data:** we send the sign-in request (our client id, the language, web or app). The person signs in on UAE PASS
  itself. UAE PASS returns the UAE PASS id, the verification level (SOP1, SOP2 or SOP3), the name in English and
  Arabic and the email. We keep the id, the level and the verified names (`uae_pass_links`) and the email on the
  account; the Emirates ID number is never read or kept, and an unverified (SOP1) account is refused before anything
  is stored. The account erase deletes the link.
- **Region:** the UAE (`id.uaepass.ae`; staging `stg-id.uaepass.ae`).
- **When it runs:** only in an environment where an operator has set the UAE PASS client keys; then a member chooses
  it at sign-in.

Whether DPA Annex C and Privacy §8 must name UAE PASS (and the other sign-in providers) is open with legal
(`apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md`, section 10, item 15).

## Cloudflare Turnstile

Cloudflare Turnstile is Cloudflare's check that tells people from bots without a puzzle. Academorix has one managed
widget per environment on its own hosts (`infra/cloudflare/turnstile.tf`, ACA-2952 wave f1):

- **Purpose:** keep bots off console sign-up and the web sign-in link (ACA-2430), the landing help chat and the
  Help Centre Assistant (public AI), and, as an opt-in exception after counsel, academy website forms
  (`apps/academorix/docs/src/internal/policies/dpia-sites-forms-bot-check.md`).
- **Data categories:** in the visitor's browser, Cloudflare's script runs small challenges that read browser and
  device signals (proof of work, proof of space, probing web APIs, browser quirks and human behaviour); Cloudflare
  sees the visitor's IP address because the browser connects to it. Turnstile does not read what the person types
  into the form. Our server then sends Cloudflare `siteverify` the widget token only; since 1 Dec 2026 it no longer
  sends the visitor's IP address (`remoteip`, optional in Cloudflare's API; data minimisation). Cloudflare answers
  success, the host and the form's `action`. We keep none of it: the token and the secret are never logged or
  returned.
- **Data subjects:** visitors to those pages: prospective academy staff and owners (sign-up, sign-in), members of
  the public and guardians (landing, Help Centre), and visitors to an academy website, who may include children.
- **Location and transfer:** Cloudflare's global network, outside the UAE. Cloudflare processes metadata in its
  data centres in the United States and Europe. Cloudflare gives no regional guarantee for `siteverify`. Transfer
  basis from the UAE: **for counsel**.
- **Retention:** on our side, nothing (the check answers reason codes only). On Cloudflare's side: under the
  Turnstile Privacy Addendum and the Cloudflare DPA, **not yet read; for counsel to confirm**.
- **Legal basis:** security of the service and of the forms (the existing assessment uses legitimate interest,
  `dpia-sites-forms-bot-check.md`); **for counsel to confirm** under the UAE PDPL.
- **Safeguards:** off until switched on per environment (`security.turnstile.enforce`, `ai.publicHelp.turnstile`,
  `sites.forms.botCheck` default `first-party`); the script loads only when the server asks for the check, never at
  page load; widget limited to our own hosts; server checks the host and `action`; fails closed; no IP address sent
  to `siteverify`; widget pre-clearance is not used, so no `cf_clearance` cookie is set on our hosts; Cloudflare is
  the processor under its customer DPA.
- **When it runs:** only in an environment where both keys are placed and a switch is on. On 1 Dec 2026 every switch
  is off.

## Cloudflare Page Shield

Cloudflare Page Shield (now called client-side security) watches the scripts our public sites and the console run,
so a script nobody added (a compromised tag, an injected dependency) is seen. It is a zone setting, applied as code
(`infra/cloudflare/page-shield/`, ACA-2952 wave f4):

- **Purpose:** security monitoring of the scripts that run on our pages.
- **Data categories:** Cloudflare adds a report-only Content Security Policy header to a sample of HTML responses.
  The visitor's browser then sends Cloudflare a report for each script it runs; Cloudflare sees the visitor's IP
  address and browser in transit. Cloudflare keeps, per script: the script URL, the host it was seen on, **the URL
  of the page where it was first seen and the most recent pages it was seen on (up to 10), including the path**,
  and first and last seen times. On the Free plan (both zones) Cloudflare does not offer connection or cookie
  monitoring or page attribution in the dashboard, so no cookie names are kept; whether it still collects page URLs
  on Free is **not stated** (a read-only check is re-run on `academorix.online`, see the DPIA addendum). The setting
  "connection URL path off" keeps a script's outbound connections as hosts only; it does not change what is kept
  of the page URL.
- **Data subjects:** today, visitors to `academorix.online` only (staging-aws and internal tools, fake data only):
  Academorix staff and testers. Off on `academorix.com` (production and GCP staging: landing, Help Centre, console,
  academy sites), so no staff, guardian, member of the public or child visiting it is reported.
- **Location and transfer:** Cloudflare's network; reports go to Cloudflare's own endpoint
  (`csp-reporting.cloudflare.com`), never through our Workers or logs. Metadata is processed in Cloudflare's data
  centres in the United States and Europe; the zones are not on Enterprise, so the Customer Metadata Boundary is not
  in use. Transfer basis from the UAE: **for counsel**.
- **Retention:** Cloudflare deletes what it knows of a script after 30 days without a report. A script that keeps
  being reported keeps its record, including the first page it was seen on, for as long as it is reported. How
  long Cloudflare keeps the raw reports is not stated.
- **Legal basis:** security of the service; **for counsel to confirm** under the UAE PDPL.
- **Safeguards:** monitor mode only (nothing is blocked); Cloudflare reporting endpoint pinned on and connection URL
  path pinned off (`page-shield.mjs` refuses any other value); alerts off; the config holds zone names, switches and
  a role mailbox only; dashboard access limited to the Academorix Cloudflare account's members (who holds access: to
  confirm); Cloudflare is the processor under its customer DPA. Open risk before `academorix.com` goes on: page
  paths may carry record ids or a one-time code (DPIA addendum,
  `apps/academorix/docs/src/internal/policies/dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md`).
- **When it runs:** monitor mode on `academorix.online` since 1 Dec 2026, the test bed. Off on `academorix.com`
  (CTO, 1 Dec 2026): it had been switched on there earlier that day, and nothing had been collected (0 scripts,
  0 page URLs on both zones). It goes on there again only through a reviewed change after the DPIA addendum's checks.

## Oversight authorities (a recipient, not a sub-processor)

Status: **DRAFT (ACA-2917), counsel reviews (an outside-party step).** A sports authority that licenses an academy is
a recipient and its own controller, not a processor of ours, so it has no row in the register below and no entry in
`PROCESSOR_CATALOGUE`. This is its record-of-processing line for the one case where a named person's data leaves an
academy for it: a named record shared for an approved request (`apps/academorix/docs/src/internal/policies/dpia-oversight.md`,
flow 3 and "Erasure and an authority's copy of a named record").

- **Purpose:** the authority's supervision of an academy it licenses, for one approved request at a time.
- **Data:** the documents the academy attaches to the shared record (document purposes only; never medical,
  safeguarding, a photo of a person, a video or a message), with size and SHA-256; no file name.
- **Data subjects:** athletes (mostly minors), their guardians and the academy's staff named in those documents.
- **Recipients:** the authority's officials inside their reach (the requester and the second approver), through a
  five-minute signed link; the authority is the controller of its copy.
- **Location:** the authority's regional cell (the UAE today, ADR 0046), `authority/<aut id>/…` in the private
  `care-files` bucket (`authority_files`, ACA-2880).
- **Retention:** the authority's own legal retention, **not the academy's erasure** (CTO working position, 30 Nov
  2026); at most 366 days on the platform, then purged. The source tenant and file ids (`source_tenant_id`,
  `source_file_id`) are kept, never shown to an official, so a cascade stays possible.
- **Legal basis:** the basis the requester states and the academy's own decision to share; per authority, **for
  counsel**.
- **When it runs:** only with the `oversightNamedRecords` flag on; off in production.
- **Open question (DPO and counsel):** should an academy's erasure cascade to the authority's copies (delete them,
  tell the authority so it decides, or none as now)? No cascade rule is built; the ids above are kept so one can be.

## The register

As of the catalogue date in `PROCESSOR_CATALOGUE_AS_OF`, with the rows added since. "Not yet confirmed" means the
region was not traced; nothing is invented.

<!-- TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent. -->

**Anthropic, zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies.** Claude API
calls are kept by Anthropic for its standard API retention period. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. The Claude API is the
platform default from the AWS cutover (owner decision 2 Dec 2026, ACA-2554), and Amazon Bedrock (eu-north-1), where the
model maker does not receive inputs or outputs, is its fallback. A request without athlete data follows the academy's
choice in Settings → AI, and if it fails on Amazon Bedrock it may be tried once on the Claude API. A request that carries
athlete data runs only on Amazon Bedrock while the operator gate `ai.provider.anthropicAthleteData` is off, whatever the
academy chose; if Amazon Bedrock cannot take it, it is refused, never sent to the Claude API (ACA-2892; CTO ruling 2 Dec
2026; `services/platform/ai/src/modules/provider/functions/provider-policy.function.ts`). Legal v1.0.3 says so (ACA-3058).

**Amazon Bedrock, always on in staging and production (owner ruling, 30 Nov 2026, via the CTO).** `ai.provider.bedrock`
defaults to on there; no academy or user override can turn it off. An operator's global off is the incident kill switch
only (audited); while it is off, a request that carries athlete data is refused. An operator's route to the Claude API
(platform default or per-capability override), and an academy's own choice of the Claude API, carry requests without
athlete data only, while the operator gate `ai.provider.anthropicAthleteData` is off. It is off in production, and stays
off unless counsel approves in writing Anthropic's standard retention and no-training terms for athlete data.

<!-- processor-register:start -->

| Name | Purpose | Where | Personal data | Status |
| --- | --- | --- | --- | --- |
| Anthropic (Claude API) | Academorix AI: the default provider for drafts, answers and summaries for staff and families, and the fallback for requests without athlete data when Amazon Bedrock fails. A request that carries athlete data never comes here while the operator gate is off, whatever the academy chose. | United States | children's first names, ages and teams; attendance, balances and invoice lines; what the person typed (contact details and ids redacted) | Off by default |
| Amazon Bedrock | Academorix AI: the fallback provider for the same drafts, answers and summaries, the provider an academy may choose instead, and, while the operator gate is off, the only route for athlete data, whatever the academy chose. | EU (eu-north-1) | the same as Anthropic | Off by default |
| Video analysis worker (RF-DETR, bib reader) | Reads match and trial video: tracks, shirt numbers, events. A CPU job reads the raw footage; a GPU job in the EU, when switched on, reads only a face-blurred copy. | EU (europe-west4) | raw trial and match video (stored in Amazon Web Services eu-south-1 (Milan, Italy) while the Gulf locations are paused, and in a Gulf location once service resumes; one location at a time, in a private S3 bucket); a face-blurred copy of the video (the EU GPU job, the Netherlands, when switched on; nothing stored there); bib and shirt-number tracks | Off by default |
| Stripe (Billing, Connect, Checkout) | Card payments, subscriptions and payouts. | Global | academy name; payer name and address; tax id; card details (in Stripe Checkout only) | In use |
| Resend | Email delivery. | United States | recipient address; subject and body (a title may name a child) | In use |
| Amazon SES | Email delivery inside our own cell, an alternative to Resend. | Our own cell (eu-south-1) | the same as Resend | Off by default |
| Twilio (SMS and Verify) | Text messages and phone verification codes. | United States | phone number; message text; verification codes | Off by default |
| Unifonic (managed SMS) | Text messages through Academorix's managed account. | Saudi Arabia | phone number; message text | In use |
| WhatsApp (Meta Cloud API) | Template messages and lead replies on WhatsApp. | Not yet confirmed | phone number; template message; CRM lead messages | Off by default |
| Expo push (Apple APNs, Google FCM) | Push notifications to the phone apps. | United States | device token; notification title and text | In use |
| Web push services | Push notifications to the browser. | Not yet confirmed | push subscription; payload | Off until configured |
| Didit (identity checks, KYC and KYB) | Verifies documents and a selfie in its own hosted flow. | EU | identity document; selfie (in its hosted flow); correlation id | Off by default |
| UAE PASS | Sign in with the UAE's national digital identity, and a verified name for UAE residents. | UAE (id.uaepass.ae) | the sign-in request (language; web or app); returned to us: UAE PASS id, verification level, name in English and Arabic, email | Off until configured |
| Google, Apple and Microsoft sign-in | Sign in with an existing account. | Not yet confirmed | OAuth exchange (name, email) | In use |
| Better Auth Infrastructure | A dashboard over sign-in activity. | Not yet confirmed | users; sessions; sign-in activity | Off until configured |
| Have I Been Pwned | Checks a new password against known breaches. | Not yet confirmed | the first 5 characters of a password's SHA-1 hash (never the password) | In use |
| Google Calendar | Pushes sessions to a staff member's calendar and reads busy times. | Not yet confirmed | sessions pushed to the calendar; busy times read | In use |
| Microsoft Outlook calendar | Pushes sessions to a staff member's calendar and reads busy times. | Not yet confirmed | sessions pushed to the calendar; busy times read | In use |
| Apple Wallet | Membership passes on the phone. | On the person's device | the member's name on the pass (kept on the device) | In use |
| Google Wallet | Membership passes on Android. | Not yet confirmed | the member's name, stored at Google | Off by default |
| Amazon Textract | Reads identity documents and receipts. | EU (eu-west-1) | identity and passport images | Off by default |
| GuardDuty malware protection | Scans every uploaded file for malware. | Our own cell (eu-south-1) | uploaded file bytes | In use |
| Amazon Web Services (databases, files) | Where the academy's data lives. | Our own cell (eu-south-1) | all of an academy's data | In use |
| Encore Cloud | Runs and deploys the backend. | Not yet confirmed | service logs and traces (no payloads on sensitive routes) | In use |
| Cloudflare (CDN, firewall, Workers, custom hostnames, Tunnel, Access) | Serves the websites and apps, filters attacks, and fronts our self-hosted tools. | Global | web traffic and form submissions; Twenty traffic through the Tunnel | In use |
| Cloudflare Turnstile | Tells people from bots on console sign-up, the web sign-in link, the public AI help chat and Help Centre Assistant, and (an opt-in exception after counsel) academy website forms. | Global | the visitor's IP address and browser signals (in Cloudflare's network; no form content); the widget token sent to siteverify (never the IP address) | Off by default |
| Cloudflare Page Shield (client-side security) | Lists the scripts our websites and the console run, to catch a script nobody added. | Global | the visitor's IP address and browser (in transit, the browser's report); kept: script URLs, the host, and the page URL (with its path) where a script was first and last seen | Off by default |
| Cloudflare Stream | Clips and live streams in the academy community. | Global | children's video; live streams; replays | Off by default |
| Sentry | Crash and error reports. | EU | None | In use |
| GlitchTip (self-hosted) | Crash and error reports on our own servers. | Our own cell (me-central-1) | None | Off until configured |
| Gatus status page (self-hosted) | The public status page. | EU (eu-west-1) | None | In use |
| Slack ops webhook | Alerts to the Academorix operators. | Not yet confirmed | None | Off until configured |
| PostHog | Product analytics. | EU | None | Off by default |
| Google Analytics 4 (tag and Measurement Protocol) | Website usage and sign-up conversions. | United States | usage; client id | Behind consent |
| Meta Pixel and Conversions API | Measures advertising sign-ups. | Not yet confirmed | SHA-256 of the founder's email; _fbp and _fbc cookies; user agent | Behind consent |
| Google Ads (offline conversions) | Measures advertising sign-ups. | Not yet confirmed | click id (gclid); hashed email | Behind consent |
| Buffer (to Instagram and Facebook) | Shares an academy's text-only posts to its own social channels. | Not yet confirmed | the shared post's text (no photo, clip or tag list) | Off by default |
| context.dev (brand import) | Proposes an academy's logo and colours from its public website. | Not yet confirmed | None | Off by default |
| CARTO basemaps | The map tiles behind the console venue map. | Not yet confirmed | the viewer's IP address (tile requests) | In use |
| Google Fonts (in emails) | Loads a font in some emails. | Not yet confirmed | the reader's IP address when the font loads | In use |
| Sanity (website content) | Edits the public website's text. | EU | None | In use |
| Twenty CRM (self-hosted) | Academorix's own sales pipeline. | Our own cell (me-central-1) | demo and DPA requests: name, email, phone, organisation (never the message) | Off by default |
| Zapier and outgoing webhooks | Sends an academy's chosen events to its own tools. | The academy's own endpoint | the event payloads the academy subscribes to | In use |
| Footbar (wearables) | Match and training data from a player's wearable. | EU | Footbar user id; session data (raw streams are never stored) | Behind consent |
| ZATCA e-invoicing | Saudi tax e-invoices. | Saudi Arabia | e-invoices | Off by default |
| Turborepo remote cache (self-hosted) | Speeds up our own builds. | Our own cell (me-central-1) | None | In use |
| Infisical | Holds our own secrets and keys. | EU (eu.infisical.com) | None | In use |
| Shopify and WordPress widget plugins | Embed Academorix widgets in an academy's own shop or site. | Not yet confirmed | Not traced yet | Off by default |

<!-- processor-register:end -->
