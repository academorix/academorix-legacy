# Sub-processor list (DRAFT, ACA-105)

Status: **draft for the DPO's review. Not signed and not published.** Prepared on 26 Nov 2026 for row 7.1. It extends
DPA v1.0 Annex C (`apps/academorix/docs/src/internal/policies/legal/v1.0/dpa.en.md` section 17) with the processing location, the provider's data processing
terms and whether the provider is used in the pilot. When signed, it replaces Annex C in DPA v1.1
(`apps/academorix/docs/src/internal/policies/dpa-v1.1-draft.md`) and feeds the provider rows in Ops > Website (`services/platform/website`, field
`processingLocation`).

ACA-2753 (29 Nov 2026) extends the Meta row to the Academorix Assistant and adds Telegram, the Apple messaging
service provider and the inbound mail provider, for the AI day-1 channels. They are drafted with the wording of legal
v1.0.2 (`apps/academorix/docs/src/internal/policies/legal/drafts/v1.0.2-outside-assistants-and-chat-channels.md`); every one is off until an academy turns the
channel on, and every channel flag is off in production.

How to read the "Location" column: a value marked **(repo)** comes from our own configuration in this repository. A
value marked **ACA-1088** is still to be read from the provider's published data-location or sub-processor page, with
the link and the date read, and our account's region; where a region can be chosen, the one closest to the UAE is
recorded. ACA-1088 had not landed when this draft was written, so those cells name the expected answer and say
**to confirm**.

The "Data processing terms" links were written from general knowledge, not opened on the day; ACA-1088 checks each
link and records the date read before this list is published.

"Pilot" says whether Customer Personal Data reaches the provider during the pilot as configured in Schedule 2.

## 1. Sub-processors (receive Customer Personal Data)

| Provider | Purpose | Data it receives | Location | Data processing terms | Pilot |
|---|---|---|---|---|---|
| Google Cloud | Hosting, databases, file storage, backups | All Customer Personal Data | Doha, Qatar, `me-central1`, backups included **(repo)** | https://cloud.google.com/terms/data-processing-addendum | Yes |
| Encore Cloud | Provisions and deploys into our Google Cloud project; tracing metadata | Trace metadata; sensitive endpoints send no payloads | Provider's own region; no academy data stored. ACA-1088: to confirm | https://encore.cloud/legal (DPA on request) | Yes |
| Amazon Web Services | Planned hosting | All Customer Personal Data after the move only | UAE, `me-central-1` **(repo)** | https://aws.amazon.com/service-terms/ (AWS GDPR DPA in the service terms) | No (after the move, with 14 days' notice) |
| Resend | Transactional email | Recipient address, email content | ACA-1088: to confirm (expected: the account's sending region; EU if offered, as closest to the UAE) | https://resend.com/legal/dpa | Yes |
| Twilio | SMS and sign-in verification codes | Phone number, message text | ACA-1088: to confirm | https://www.twilio.com/legal/data-protection-addendum | Yes |
| Unifonic | SMS | Phone number, message text | Saudi Arabia (provider's regional platform). ACA-1088: to confirm | https://www.unifonic.com/en/legal (DPA on request) | Yes, if the academy chooses it |
| Meta (WhatsApp Business Platform) | WhatsApp notices and family invites, only when the academy turns the channel on; and conversations with the Academorix Assistant on a separate assistant number, only when the academy turns `ai.channels.whatsapp` on and the person links it (ACA-2733) | Phone number, message text (kind-only for invites, never a child's name); for the assistant: the person's number and messages, and replies built from allow-listed facts (a child's first name only with the guardian's AI yes) | ACA-1088: to confirm (Meta's Cloud API data centres; local storage option if offered near the UAE) | https://www.whatsapp.com/legal/business-data-processing-terms | No (off until the academy turns it on) |
| Telegram | Conversations with the Academorix Assistant through the Bot API, only when the academy turns `ai.channels.telegram` on and the person links it (ACA-2737). Whether Telegram is a sub-processor or a channel the person directs waits for counsel (question 2) | Telegram user id and chat id, message text, replies built as for WhatsApp | ACA-1088: to confirm (where Telegram stores and processes Bot API messages; bot chats are cloud chats, not end-to-end encrypted: to confirm) | ACA-1088: to confirm (whether Telegram offers a data processing agreement for the Bot API) | No (off until the academy turns it on; a fake provider until the owner sets up the bot, ACA-2759) |
| Apple (Messages for Business) and the messaging service provider [to be named] | Conversations with the Academorix Assistant on iPhone, only when the person starts them, the academy turns `ai.channels.apple` on and the person links it (ACA-2739) | Message text and Apple's opaque conversation id, not a phone number (to confirm for the chosen provider); replies built as for WhatsApp | ACA-1088: to confirm (the chosen provider's and Apple's regions; the owner chooses the provider, owner step ACA-2757) | ACA-1088: to confirm (the chosen provider's terms) | No (off until the owner chooses the provider and the academy turns it on; a fake provider until then) |
| Inbound mail provider [to be named] | Receiving emails people send to the Academorix Assistant, only when the academy turns `ai.channels.email` on and the person links the address (ACA-2738). Replies go out through Resend | Sender's address and the email (attachments ignored; only the reply text enters our transcript) | ACA-1088: to confirm (the provider's region, and whether its API deletes a received email, as `apps/academorix/docs/src/internal/policies/reply-by-email-privacy-note.md` requires) | ACA-1088: to confirm | No (off until the academy turns it on) |
| Expo | Push notification delivery to the apps | Device token, notification text | ACA-1088: to confirm | https://expo.dev/dpa | Yes |
| Google (Firebase Cloud Messaging) | Android push, through Expo | Device token, notification text | Global Google infrastructure | https://firebase.google.com/terms/data-processing-terms | Yes |
| Apple (APNs) | iPhone and iPad push, through Expo | Device token, notification text | Global Apple infrastructure | Apple Developer Program License Agreement | Yes |
| Cloudflare | Websites, attack protection, routing (academy custom domains). Note (ACA-2952, 1 Dec 2026): also Turnstile, the bot check on our own forms (off until switched on; the IP address is not sent to `siteverify`), and Page Shield, the script monitor (off on `academorix.com`; monitor on `academorix.online`, fake data only); see `apps/academorix/docs/src/internal/policies/dpia-cloudflare-turnstile-page-shield-addendum-2026-12-01.md` | Traffic in transit, IP addresses | Global edge network | https://www.cloudflare.com/cloudflare-customer-dpa/ | Yes |
| Stripe | Plan fees; family payments and payouts only when online payments are activated | Payer name, email, payment details | ACA-1088: to confirm | https://stripe.com/legal/dpa | Plan fees only; family payments no (clause 3.5) |
| Google Calendar | Calendar sync, only when a member connects their calendar | Session titles, times, places | Global Google infrastructure. ACA-1088: to confirm | https://workspace.google.com/terms/dpa_terms.html | No unless a member connects it |
| PostHog | Product analytics, masked replay, only with consent | No personal data by design (catalogued props, ids redacted) | EU **(repo)** | https://posthog.com/dpa | Yes, after consent |
| Sentry | Crash and error reports | No personal data by design | EU, until the DSNs move to the self-hosted GlitchTip (section 2) **(repo)** | https://sentry.io/legal/dpa/ | Yes |
| Better Stack | Status page | No academy data | eu-west-1 **(repo)** | https://betterstack.com/dpa | Yes |
| Footbar | Wearables, only when a guardian consents | Athlete's session metrics | ACA-1088: to confirm | Footbar partner terms | No unless a guardian connects |
| Anthropic | Academorix AI (Claude API), the default provider (owner decision 2 Dec 2026, ACA-2554), only when the academy turns AI on; also the automatic fallback for requests without athlete data when Amazon Bedrock fails. A request that carries athlete data never comes here while the operator gate `ai.provider.anthropicAthleteData` is off, whatever the academy chose (ACA-2892; CTO ruling 2 Dec 2026) | Minimal prompt data (section 6 of the DPIA) | United States (`inference_geo` "us") **(repo)** | https://www.anthropic.com/legal/commercial-terms (DPA incorporated). Zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies | No: AI features are off in the pilot (Schedule 2). Outside the pilot, off until the academy's admin turns AI on |
| Amazon Web Services (Amazon Bedrock) | Academorix AI, the fallback provider and the provider an academy may choose instead, only when the academy turns AI on. While the operator gate `ai.provider.anthropicAthleteData` is off, the only route for athlete data, whatever the academy chose | As above | Stockholm, `eu-north-1`, in-region only **(repo)** | AWS service terms | No: AI features are off in the pilot (Schedule 2). Outside the pilot, off until the academy's admin turns AI on (production default 26 Nov 2026 to the AWS cutover, ACA-2391; fallback after that, ACA-2554) |

<!-- TODO(v1.0.3): align with the signed-off v1.0.3 wording: approved AI providers (AWS; Anthropic; Google when added) in the EU or the US, with consent. -->

## 2. Not sub-processors

| Service | Why |
|---|---|
| Chatwoot (`support.academorix.com`), GlitchTip (`errors.academorix.com`), Twenty CRM | Self-hosted by Academorix on its own cloud account (ADR 0044); our staff only |
| Sanity, Google Analytics 4, Meta Conversions API, Google Ads | Our website and marketing only; no Customer Personal Data |
| Buffer | Only for an academy that connects its own account; the academy's recipient, not ours |
| context.dev, Cloudflare Stream | Off everywhere; listed in their own draft assessments |
| Claude, ChatGPT, Cursor and Codex, when a guardian connects one to their own account | The guardian's own assistant: a disclosure the guardian directs, not our sub-processor (the owner's working position, pending counsel question 9, ACA-2762). For staff, a connection happens on the academy's instruction (`ai.connectors.staff`, off by default), and the DPA says so (legal v1.0.2 draft) |
| Intercom | **Declined** by the owner on 23 Nov 2026 (its data is stored in the United States). The chat was off by default (`support.chat.provider` none); the chat, its `IntercomIdentitySecret` and the provider option were removed from the code (ACA-2884), and settings migration 5 resets any stored value. Support runs on Zoho Desk |

## 3. Changes against DPA v1.0 Annex C

1. Adds Meta (WhatsApp) and Google Calendar, each optional and off in the pilot. (An earlier draft also added Intercom;
   the owner declined it on 23 Nov 2026, ACA-2884, and it is listed in section 2 instead.)
2. Adds a location and the provider's DPA link to every row.
3. Marks Sentry as replaceable by the self-hosted GlitchTip (no change of sub-processor needed when it moves).
4. Notice before any addition stays 30 days (DPA section 7).
5. Amendment 30 Nov 2026 (ACA-2872 r7, owner-approved): the Amazon Web Services (Bedrock) row named no
   model from then on (it said "GLM-5") and no longer made Bedrock wait for an operator to switch to
   it. The provider, purpose, location and terms cells were unchanged then.
6. Amendment 30 Nov 2026 (ACA-2872, owner-approved through the CTO): the Amazon Bedrock row
   says what is true since 26 Nov (ACA-2391): Amazon Bedrock is the default AI provider, and its Pilot
   cell says it is off until the academy's admin turns AI on (no longer "flag off"). The Anthropic row
   names the three cases it is used in: the academy chooses it, a web search, or the automatic
   fallback when Amazon Bedrock is unavailable, for an academy that has not chosen a provider
   (`services/platform/ai/src/modules/ai/functions/fallback.function.ts`; the switch `ai.fallback.crossProvider` stays on). The provider,
   data, location and terms cells are unchanged.
7. Amendment 30 Nov 2026 (ACA-2892, CTO): Anthropic declined zero data retention on 30 Nov 2026, so the
   Anthropic row's terms cell records "Zero data retention: declined by Anthropic, 30 Nov 2026; standard
   API retention applies". Amazon Bedrock is the platform default in every environment, and a request
   that carries athlete data never goes to the Claude API because Amazon Bedrock is off or failed: it
   is refused unless the academy itself chose the Claude API. The automatic fallback in the Anthropic
   row therefore covers requests without athlete data only. The provider, data and location cells are
   unchanged.
8. Adds Telegram, the Apple messaging service provider and the inbound mail provider, and extends the Meta row to the
   Academorix Assistant (ACA-2753); each is optional and off until the academy turns its channel on.
9. Annex C and Privacy section 8 of legal v1.0.2 carry the same four rows. Publishing v1.0.2 with the 30 days' notice
   starts the clock for all four at once; no academy turns a channel on before it has run.
10. Amendment 2 Dec 2026 (ACA-2554, owner decision and CTO rulings; wording ACA-3058, signed by the owner on 2 Dec 2026,
   FIG-88, "I sign the AI texts"; counsel reviews after launch). Claude models are not available to us on Amazon
   Bedrock. Academorix AI requests are processed in the United States or the European Union, and are not used to train models. From the AWS cutover, the Claude API (Anthropic, United States) is the
   platform default and Amazon Bedrock (Stockholm, `eu-north-1`) is its fallback; one per-task model map applies to
   both. The statements in amendments 6 and 7 that Amazon Bedrock is the default describe 26 Nov 2026 to the cutover. A
   request without athlete data that fails on Amazon Bedrock may be tried once on the Claude API. The exception in
   amendment 7 for an academy that chose the Claude API ends with the release that carries ACA-2554 (on development
   2 Dec 2026): while the operator gate `ai.provider.anthropicAthleteData` is off, a request that carries athlete data
   runs only on Amazon Bedrock in `eu-north-1`, whatever the academy chose, and is never sent or retried to the Claude
   API. The gate stays off in production; it would go on only if counsel approves, in writing, Anthropic's standard
   retention and no-training terms for athlete data. Even then, athlete data would go to the Claude API only for an
   academy that has explicitly chosen it, never under the platform default. The Pilot cells of both rows now say the
   pilot keeps AI off (Schedule 2). The location and terms cells are unchanged. Annex C and Privacy section 8 of legal
   v1.0.3 (a material version, re-accepted through the existing flow) say the same.
11. Interim EU hosting, 3 Dec 2026 (ACA-3137; the owner-signed interim EU hosting package, FIG-88). Annex C and Privacy
   section 8 of legal v1.0.5 (a material version) replace the Google Cloud line and the "planned hosting" Amazon Web
   Services line with one line: Amazon Web Services, application hosting, databases, file storage and backups, in the
   locations and with the status set out in DPA section 8 (Milan, Italy, eu-south-1: active, temporary; the UAE,
   Bahrain and Saudi Arabia: paused due to current circumstances). Where the table below names Doha, Qatar or a planned
   UAE region as where Customer Personal Data is hosted, read that.
12. Cloudflare Stream, 3 Dec 2026 (ACA-3137; the owner-signed Cloudflare Stream addition to the community DPIA and
   the `community_video` consent, FIG-88; place words from the interim EU hosting package, part 4 rows 10 and 11).
   Cloudflare, our video provider, handles community live video, clips and replays and may process and serve them
   from its network around the world, only with a guardian's `community_video` yes. Everything else in the
   community stays in the Academorix backend, which is hosted on AWS in Milan, Italy, for now. The "Cloudflare
   Stream: off everywhere" line in section 2 reads: off until `community.video.available` is turned on, then a
   sub-processor for community video. The /trust sub-processor table names Cloudflare for community video; the
   UAE region policy (`data-regions.ts`) and the processor row (`processors.ts`) say the same.
