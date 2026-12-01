# notifications

Intents → `shouldDeliver` (the recipient's preferences over the academy's defaults: channel
matrix, per-child pauses, quiet hours, instant / digest, mandatory categories) → an inbox row
(deduped on recipient + `dedupeKey`) and one delivery row per channel → sent now, at the end of
quiet hours, or in the daily digest. Failed deliveries retry on the domain's `RETRY_POLICY`
(1m → 5m → 30m → 2h, 5 attempts).

**Channels.** in-app (the inbox) · email via Resend or Amazon SES, by configuration (`email.provider` in `lib/env-config.ts`, default `resend`; SES = `SesAccessKeyId` + `SesSecretAccessKey`, runbook "Amazon SES"; `ResendApiKey`; missing ⇒ on Encore's local
cloud the email goes to the Mailpit container — read it at http://localhost:8025, `MAILPIT_URL`
overrides, local only; `encore test` marks it `skipped`; in any cloud environment a missing key
is an outage — `log.error` and the delivery `failed: not configured`, retried on the normal policy) rendered from `@academorix/emails` (payment-due, payment-failed,
session-change, digest, announcement) · push via Expo (`ExpoAccessToken` optional; dead tokens
revoked) · SMS through the academy's provider — Unifonic or Twilio behind one port
(`providers/`), see below · WhatsApp through Academorix's number on Meta's Cloud API, see below.
Daily digests on SMS / WhatsApp go through the same provider paths (one short text per recipient
× send time). Recipient email
addresses come from `identity.contacts` (internal, added for this service) at send time and are
never stored here.

| Endpoint                                                    | Method      | Path                                                                          | Gate                                                                |
| ----------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `notifications` / `notificationCounts`                      | GET         | `/notifications[/counts]`                                                     | self                                                                |
| `markNotifications`                                         | POST        | `/notifications/mark`                                                         | self (ids or "all")                                                 |
| `actOnNotification`                                         | POST        | `/notifications/:id/act`                                                      | self; Pay only navigates                                            |
| `notificationPreferences` / `updateNotificationPreferences` | GET / PATCH | `/notifications/preferences`                                                  | self; locked mandatory cells refuse                                 |
| `registerPushDevice`                                        | POST        | `/notifications/push-devices`                                                 | self; Expo token                                                    |
| `unregisterPushDevice`                                      | POST        | `/notifications/push-devices/revoke`                                          | self; revokes own device on sign-out, idempotent                    |
| `unregisterPushDeviceByPath`                                | DELETE      | `/notifications/push-devices/:token`                                          | legacy (G5): the same for older app builds                       |
| `adminNotificationSettings` / `updateNotificationDefaults`  | GET / PATCH | `/notifications/admin/settings`                                               | console.access / notifications.settings.edit                        |
| `testNotificationChannel` (13.8)                            | POST        | `/notifications/admin/test-send` — one test on one channel, to the caller only | notifications.settings.edit                                         |
| `emailBrandingPreview` (#65)                                | GET         | `/notifications/admin/email-branding/preview` — a sample email in the academy frame | console.access |
| `sendEmailBrandingTest` (#65)                               | POST        | `/notifications/admin/email-branding/test-send` — that sample, to the caller only | notifications.settings.edit |
| `previewAudience` / `sendAnnouncement`                      | POST        | `/notifications/admin/audience/preview`, `/notifications/admin/announcements` | announcements.send                                                  |
| `adminAudienceOptions`                                      | GET         | `/notifications/admin/audience/options`                                       | announcements.send (scopes from tenancy, teams from the schedule)   |
| `announcements`                                             | GET         | `/notifications/announcements`                                                | self: sent ones received; senders see all (pinned, newest; 50)      |
| `adminDeliveryLog` / `retryDelivery`                        | GET / POST  | `/notifications/admin/deliveries[/:id/retry]`                                 | notifications.deliveries.retry                                      |
| `emitIntents`                                               | POST        | `/internal/notifications/intents`                                             | internal: safety, identity (tenant from AuthData)                   |
| `runDeliveries` / `runDigests`                              | POST        | `/internal/notifications/…`                                                   | internal (crons)                                                    |
| `jobsHeartbeat`                                             | POST        | `/internal/notifications/heartbeat`                                           | internal; time `runDeliveries` last finished (cache key, no tenant data) for config's `GET /health/deep` |
| `sendTransactionalEmail`                                    | POST        | `/internal/notifications/transactional-email`                                 | internal: identity (verification / magic-link emails; no inbox row) |
| `smsProviderConfig` / `updateSmsProviderConfig`             | GET / PUT   | `/notifications/admin/providers/sms`                                          | marketing.view or settings.tenant.edit / settings.tenant.edit       |
| `setSmsProviderCredentials`                                 | PUT         | `/notifications/admin/providers/sms/credentials`                              | notifications.providers.manage; write-only, encrypted, never returned |
| `verifySmsProviderConfig`                                   | POST        | `/notifications/admin/providers/sms/verify`                                   | settings.tenant.edit; provider call + test SMS to the admin's number |
| `smsWebhook`                                                | POST (raw)  | `/notifications/webhooks/sms/:provider/:tenantId`                             | **public**, provider-signed (Twilio `X-Twilio-Signature`; Unifonic bearer / HMAC) — 401 otherwise |
| `resendWebhook`                                             | POST (raw)  | `/notifications/webhooks/resend`                                              | **public**, Svix-signed (`ResendWebhookSecret`) — 401 otherwise; 503 + `log.error` without the secret |
| `sesWebhook`                                                | POST (raw)  | `/notifications/webhooks/ses`                                                 | **public**, SNS-signed + topic ARN of `email.ses.accountId` / `region` — 401 bad signature or cert host, 403 foreign topic, 503 + `log.error` unconfigured |
| `whatsappWebhookVerify` / `whatsappWebhook`                 | GET / POST (raw) | `/notifications/webhooks/whatsapp`                                       | **public**; GET = Meta's handshake (`WhatsAppWebhookVerifyToken`), POST = `X-Hub-Signature-256` (`WhatsAppAppSecret`) — 401 otherwise |
| `syncMarketingConsent` / `deliverMarketing` / `sendMarketingTest` | POST  | `/internal/notifications/marketing-…`                                         | internal: marketing (second consent layer, hand-off, test to the caller) |

**Events → intents.** `invoice-changed`, `refund-changed`, `wallet-credited` (commerce) →
payments; `session-changed` (scheduling) → schedule / rsvp for the athletes' guardians;
`attendance-submitted` → attendance.marked_absent; `offer-changed` (people) →
announcements.place_offer; `guardian-linked` keeps the `guardian_links` read model. Goals
(`goals.ts`): `goal-proposed` → the team's coaches; `goal-status-changed`, `goal-achieved`,
`goal-due-soon` → the athlete and guardians; `goal-cheered` → the athlete — all as
`progress.goal_updated` (a title and a link, never a number or a note). Trial (`trial.ts`):
`trial-reminder` (tenancy; 7 and 1 days before the trial ends, the day it ends, and 30, 60, 83 and
89 days after, Legal v2.2 T11) → `account.trial_reminder`, in-app + email, to the academy's billing
managers (mandatory; deduped per notice offset). Every notice says no charge is made without a
chosen plan; the ones after the end name the export window and the deletion day. Categories
come from `@academorix/domain` (`NOTIFICATION_CATEGORIES`), so a new one (e.g. Documents & forms)
needs no change here beyond its producer.

**Staff push (spec 054 B5, row 15.12).** Front desk (approval requested), finance (expense
submitted), people (registration submitted), medical (clearance due, daily) and safety (incident
reported) call `emitIntents` with the domain's `staffIntents`, recipients from
`iam.permissionHolders` in the record's scope. The copy is kind-only: push / SMS / WhatsApp send
`STAFF_TEMPLATE_COPY` (templates.ts) in the recipient's language and email renders `staff-task`
(en / ar / ru), unless the academy published its own wording. Every push's `data` carries
`notificationId`, `deepLink`, `consoleLink`, `tenantId` and `persona` (`staff` for this
category): the app switches academy (membership-checked) and persona before it opens the record.

**Announcements.** Audience = personas × scopes from iam grants (guardian / athlete grants sit on
the root), or team rosters (people) → guardians; recipients are resolved when sent or scheduled;
the deliveries cron releases scheduled ones.

Crons: `notifications-deliveries` (1 min: due / deferred / retries / scheduled announcements),
`notifications-digests` (15 min). Secrets: `ResendApiKey`, `ResendWebhookSecret`,
`ExpoAccessToken` (optional), `WebPushVapidPrivateKey` (browser push, web-push.ts), `WhatsAppAccessToken`, `WhatsAppAssistantAccessToken` (the assistant's own sender, ACA-2733), `WhatsAppAppSecret`,
`WhatsAppWebhookVerifyToken`, plus the SMS ones below — names only, a human sets each value.

## Resend events

Every email carries Resend tags `tenant` + `delivery`; `POST /notifications/webhooks/resend`
(Svix-signed, ≤ 5 min old) maps `email.delivered` → delivery `delivered`, `email.opened` /
`email.clicked` → `delivery-updated` opened / clicked (marketing's open / click counts), a
**permanent** `email.bounced` → delivery `bounced` + the address suppressed for that academy
(every email), `email.complained` → suppressed for marketing email + `inbound-keyword`
(channel `email`) so marketing records the opt-out. `email_suppressions` keeps only the SHA-256
of the address; the send path checks it before every email. Resend dashboard: add the endpoint
`https://<api host>/notifications/webhooks/resend` with events delivered, opened, clicked,
bounced, complained; set its signing secret as `ResendWebhookSecret`.

## WhatsApp (Meta Cloud API)

Academorix's managed WhatsApp Business number (`providers/whatsapp.ts` port, `whatsapp-send.ts`,
webhooks in `whatsapp.ts`; ADR `apps/academorix/docs/src/internal/adr/0003-whatsapp-cloud-api.md`). Config:
`envConfig().whatsapp` — the Phone Number ID per environment (public) and the template name /
languages. Without the number id, `WhatsAppAccessToken` or `WhatsAppAppSecret` the channel reports
unavailable everywhere (`channelAvailability`) and a send fails `not configured: set …`.

- Inside the 24-hour customer-service window (the person wrote to us) a free-form text; outside
  it the approved utility template `academy_update` (EN + AR), body:
  `New message from {{1}}: {{2}}` — {{1}} academy name, {{2}} the notification text (one line).
- Consent as for SMS: preferences, the marketing second layer, the CRM contact blocker for lead
  messages, and STOP / إيقاف from the number stops every WhatsApp message from that academy
  (confirmed once) until START. `whatsapp_contacts` keeps the window and opt-out per SHA-256;
  the STOP is also kept on the suppression list `text_suppressions` (an HMAC of the number, no
  member link, ACA-2203), which every WhatsApp and SMS send checks first and only START clears.
  A STOP is an upsert, as the SMS STOP is: it is recorded in every academy, so it holds even if
  the academy's row was deleted (a member's erasure deletes it) and a co-holder of the number, such
  as the other guardian, is refused afterwards. Only an academy that held the number (a contact row
  from a message it sent, or a WhatsApp delivery to its hash) sends the confirmation; a row an
  earlier STOP wrote does not count, so a repeat STOP is never confirmed by academies that never
  messaged the number (`delivery-channels.test.ts`, deleted-row test).
- Webhook: callback `https://<api host>/notifications/webhooks/whatsapp`, verify token =
  `WhatsAppWebhookVerifyToken`, subscribe to `messages`. Statuses `delivered` / `read` / `failed`
  update the delivery and publish `delivery-updated` (read → opened).
- **The assistant's own sender (ACA-2733, `whatsapp-interactive.ts`).** The Academorix Assistant
  writes from a second number on the same Meta app, never this one: `envConfig().whatsapp.assistantPhoneNumberId`
  per environment (set by the owner; "" = none, and production waits for owner step ACA-2758) and the
  secret `WhatsAppAssistantAccessToken`; the app secret and the webhook are shared. After the one
  signature check every event is routed by the number Meta names (`value.metadata.phone_number_id`,
  `whatsappSenderFor`): the messaging number's events take the path above, unchanged; the assistant
  number's inbound is published only as `assistant-whatsapp-inbound` for the assistant channel adapter
  (never `whatsapp-inbound`, never a thread), once per Meta message id and only within five minutes;
  its statuses never touch a delivery; an event for neither number (or naming none, once an assistant
  number exists) is dropped. STOP / START on the assistant number use the same keywords, act on the
  assistant number only (`assistant_whatsapp_contacts`, the suppression list's keyed HMAC, no person
  or academy) and are confirmed from it; a STOP on the messaging number never stops the assistant.
  `sendFromAssistant` sends only from the assistant number, never to a stopped phone, and free-form
  text only inside the window the phone opened. While no assistant number is set, an event naming the
  messaging number (or none) is the messaging number's, as before, and an event naming any other number
  is dropped: the assistant number receives on the shared app before its id is set, and its messages
  must never reach the relay or its STOP the academies (F-AI-08).
- **Assistant interactive messages, window and templates (ACA-2734).** Inside the 24-hour window the
  assistant number sends text and interactive messages (up to 3 reply buttons, or a list of up to 10
  rows), each checked against Meta's limits before it goes (`providers/whatsapp-interactive-message.ts`
  `interactiveProblems`). A pressed reply button (`button_reply`), a picked row (`list_reply`) or a
  template's quick-reply button reaches the adapter as `reply` (kind, reply id `ax.…`, title) with
  `contextMessageId`; typed text never carries a reply, and STOP / START are read from typed text only.
  Outside the window only the assistant's own Utility templates go (`whatsapp-assistant-templates.ts`:
  `ax_assistant_answer_ready`, `ax_assistant_approval_waiting`, `ax_assistant_morning_brief` with the
  date as `{{1}}`, each with one quick reply), and only when `whatsapp_templates` says Meta approved it
  as UTILITY in the language: the reader's language, else English, else nothing. English and Arabic
  are submitted first, then the other thirteen languages; `assistantTemplateSubmission` is the exact
  `message_templates` body, submitted in the business account the catalogue syncs (the catalogue sync
  stays behind `envConfig().whatsapp.templateSync`, so until it runs nothing is approved and nothing
  goes outside the window). A template carries no name, record or contact: parameters are checked
  (`templateParamProblem`) and a quick-reply payload must be an `ax.` reply id. `sendAssistantReply`
  sends an answer's channel form as session messages while the window is open, else the template,
  and reports how many messages wait for the person's reply. The fake (`fakeWhatsApp({ assistant,
  templates })`, `fakeWhatsAppInbound`) covers all of it.
- **Fallback (13.2, a durable workflow since BL 14.15).** A transactional WhatsApp send that
  returns `sent` starts a `message-fallback` run (`workflows.ts`, run id `msg-fallback:<delivery>`)
  in the same transaction. Its async `whatsapp-delivered` step waits up to 10 minutes for the
  status webhook: `delivered` / `read` end the run; `failed`, or no receipt in 10 minutes, runs
  the academy's fallback order (SMS, then email) once. A send that fails synchronously still
  falls back at once (`withFallback`). Marketing never falls back. The engine's tables come from
  migration 12; it ticks on `notifications-workflow-tick` (a poke) and the one-minute
  `notifications-workflows` cron (`jobs.ts`). Stuck runs: `GET /notifications/workflow-runs`
  (`workflows.view`), detail and cancel (`workflows.manage`) — the console's Settings → Workflow
  runs.

**Seeing it locally.** Email: `encore run`, trigger anything that mails (sign-up verification, an
announcement with the email channel, an invoice) and open http://localhost:8025. Push: register a
real Expo token from a device build (`registerPushDevice`); without `ExpoAccessToken` Expo still
accepts it. The console's delivery log (`/notifications/admin/deliveries`) shows every attempt,
its status and provider ref (`mailpit:…`, Resend id, Expo ticket id).

Settings → Notifications' template list is `NOTIFICATION_TEMPLATES` in `templates.ts`; `sent30d` counts deliveries per `category.kind` in the last 30 days.

## SMS (spec 048)

One port (`providers/sms.ts`), two adapters (`unifonic.ts`, `twilio.ts`), chosen per academy in
`provider_configs` (provider, account model, sender, status). SMS is available to an academy only
while its config is `verified` (a provider call plus a test SMS to the admin's own number); a BYO
authentication failure pauses it and tells the admin who set it up.

- **Managed** (Academorix's account): secrets `UnifonicAppSid`, `UnifonicWebhookSecret`,
  `TwilioAccountSid`, `TwilioApiKeySid`, `TwilioApiKeySecret` (restricted key: Messaging →
  Messages: Create + Read; used for every call), `TwilioAuthToken` (webhook signatures only) —
  names only, a human sets each value. BYO Twilio takes the same four fields.
- **BYO** (the academy's account): credentials are the settings `secret` keys
  `notifications.providers.sms.<provider>.credentials` (`settings-definitions.ts`), sealed by
  settings under the academy data key, written as the member through `settings.putValue` and read
  only by this module (`settings.moduleSecret` / `moduleSecretStatus`). A former
  `provider_credentials` row (`ProviderCredentialKey`) is moved on first use, then deleted. They
  are never returned, logged or audited.
- Marketing intents (category `marketing`) reach a channel only with an opt-in in
  `marketing_consents` (kept in step by marketing) — the second consent layer.
- Webhooks: `POST /notifications/webhooks/sms/:provider/:tenantId`, signature-verified with that
  academy's (or the managed) credentials. Status → the delivery row + `delivery-updated`;
  STOP / إيقاف / توقف / الغاء → `inbound-keyword` (marketing appends the opt-out) and one
  confirmation (Twilio answers its own English keywords itself).
- Each SMS delivery records `provider`, `account_model`, `units` (segments) and a SHA-256 of the
  number (`to_hash`, for STOP matching) — never the number.

## Platform wording (hardcoded-scan move 7)

Under an academy's own wording (2.47) sits the platform's: `platform_copy_versions` (migration 28, global by
design), edited in Ops > Notification wording. Support gates it (`ops-notification-copy.ts`,
`/support/operator/notification-copy*`) and calls the internal endpoints here (`platform-copy-api.ts`,
`/internal/ops/notifications/platform-copy*`: the catalogue, one key in one language, save draft, discard, publish,
withdraw). For one recipient's language `renderCopy` (`copy.ts`) takes: the academy's published row, else the
platform's newest published version (`platform-copy.ts`, cached a minute per key and channel), else the code's built-in
wording in the recipient's language (the booking and credit notices in en / ar / ru), else the producer's text. A row
in another language never hides the built-in wording of the recipient's. A withdrawn version sends a language back to
the code's text; with no platform row nothing changes. A platform version is checked like an academy's (`checkSave`:
the per-key `{{variables}}`, the length limits, the emails and safety texts that are fixed). Reads: every operator.
Writes: the roster capability `platform_config`, a second factor and a reason of 10 to 500 characters; the change goes
to the operator trail (key, language, channel, version; never the words).

## WhatsApp template catalogue (13.5)

`whatsapp-templates.ts` mirrors Meta's template list (name x language x approval status) into the global `whatsapp_templates` table hourly. Needs `envConfig().whatsapp.templateSync` (an explicit switch, off in every environment until `academy_update` is approved in WhatsApp Manager), `envConfig().whatsapp.businessAccountId` (staging is Meta's test account; production stays empty until the real number is registered) and the existing `WhatsAppAccessToken`; otherwise it is a no-op. `readiness()` answers whether a kind's template is usable per language. Console display and per-module templates: 13.8.

## Amazon SES events

With `email.provider = ses`, every email is sent by `providers/ses.ts` (SES v2 `SendEmail`, raw MIME,
SigV4 on `node:crypto`) with the same `tenant` + `delivery` tags. SES publishes Delivery / Bounce /
Complaint through a configuration set to SNS, which calls `POST /notifications/webhooks/ses`
(`ses-webhook.ts`): the certificate host and signature are verified, then the topic ARN, before anything
is read; the event then takes the same path as Resend's (`applyEmailEvent`). Tests: `fakeSes()`
(`providers/fake-ses.ts`). No fallback between providers.
