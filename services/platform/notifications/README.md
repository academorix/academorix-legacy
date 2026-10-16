# notifications

Intents → `shouldDeliver` (the recipient's preferences over the academy's defaults: channel
matrix, per-child pauses, quiet hours, instant / digest, mandatory categories) → an inbox row
(deduped on recipient + `dedupeKey`) and one delivery row per channel → sent now, at the end of
quiet hours, or in the daily digest. Failed deliveries retry on the domain's `RETRY_POLICY`
(1m → 5m → 30m → 2h, 5 attempts).

**Channels.** in-app (the inbox) · email via Resend (`ResendApiKey`; missing ⇒ on Encore's local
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
| `unregisterPushDevice`                                      | DELETE      | `/notifications/push-devices/:token`                                          | self; revokes own device on sign-out, idempotent                    |
| `adminNotificationSettings` / `updateNotificationDefaults`  | GET / PATCH | `/notifications/admin/settings`                                               | console.access / notifications.settings.edit                        |
| `previewAudience` / `sendAnnouncement`                      | POST        | `/notifications/admin/audience/preview`, `/notifications/admin/announcements` | announcements.send                                                  |
| `adminAudienceOptions`                                      | GET         | `/notifications/admin/audience/options`                                       | announcements.send (scopes from tenancy, teams from the schedule)   |
| `announcements`                                             | GET         | `/notifications/announcements`                                                | self: sent ones received; senders see all (pinned, newest; 50)      |
| `adminDeliveryLog` / `retryDelivery`                        | GET / POST  | `/notifications/admin/deliveries[/:id/retry]`                                 | notifications.deliveries.retry                                      |
| `emitIntents`                                               | POST        | `/internal/notifications/intents`                                             | internal: safety, identity (tenant from AuthData)                   |
| `runDeliveries` / `runDigests`                              | POST        | `/internal/notifications/…`                                                   | internal (crons)                                                    |
| `sendTransactionalEmail`                                    | POST        | `/internal/notifications/transactional-email`                                 | internal: identity (verification / magic-link emails; no inbox row) |
| `smsProviderConfig` / `updateSmsProviderConfig`             | GET / PUT   | `/notifications/admin/providers/sms`                                          | marketing.view or settings.tenant.edit / settings.tenant.edit       |
| `setSmsProviderCredentials`                                 | PUT         | `/notifications/admin/providers/sms/credentials`                              | settings.tenant.edit; write-only, encrypted, never returned         |
| `verifySmsProviderConfig`                                   | POST        | `/notifications/admin/providers/sms/verify`                                   | settings.tenant.edit; provider call + test SMS to the admin's number |
| `smsWebhook`                                                | POST (raw)  | `/notifications/webhooks/sms/:provider/:tenantId`                             | **public**, provider-signed (Twilio `X-Twilio-Signature`; Unifonic bearer / HMAC) — 401 otherwise |
| `resendWebhook`                                             | POST (raw)  | `/notifications/webhooks/resend`                                              | **public**, Svix-signed (`ResendWebhookSecret`) — 401 otherwise; 503 + `log.error` without the secret |
| `whatsappWebhookVerify` / `whatsappWebhook`                 | GET / POST (raw) | `/notifications/webhooks/whatsapp`                                       | **public**; GET = Meta's handshake (`WhatsAppWebhookVerifyToken`), POST = `X-Hub-Signature-256` (`WhatsAppAppSecret`) — 401 otherwise |
| `syncMarketingConsent` / `deliverMarketing` / `sendMarketingTest` | POST  | `/internal/notifications/marketing-…`                                         | internal: marketing (second consent layer, hand-off, test to the caller) |

**Events → intents.** `invoice-changed`, `refund-changed`, `wallet-credited` (commerce) →
payments; `session-changed` (scheduling) → schedule / rsvp for the athletes' guardians;
`attendance-submitted` → attendance.marked_absent; `offer-changed` (people) →
announcements.place_offer; `guardian-linked` keeps the `guardian_links` read model. Goals
(`goals.ts`): `goal-proposed` → the team's coaches; `goal-status-changed`, `goal-achieved`,
`goal-due-soon` → the athlete and guardians; `goal-cheered` → the athlete — all as
`progress.goal_updated` (a title and a link, never a number or a note). Trial (`trial.ts`):
`trial-reminder` (tenancy, day 10 and day 14 of the 15-day trial) → `account.trial_reminder`,
in-app + email, to the academy's billing managers (mandatory; deduped per trial day). Categories
come from `@academorix/domain` (`NOTIFICATION_CATEGORIES`), so a new one (e.g. Documents & forms)
needs no change here beyond its producer.

**Announcements.** Audience = personas × scopes from iam grants (guardian / athlete grants sit on
the root), or team rosters (people) → guardians; recipients are resolved when sent or scheduled;
the deliveries cron releases scheduled ones.

Crons: `notifications-deliveries` (1 min: due / deferred / retries / scheduled announcements),
`notifications-digests` (15 min). Secrets: `ResendApiKey`, `ResendWebhookSecret`,
`ExpoAccessToken` (optional), `WhatsAppAccessToken`, `WhatsAppAppSecret`,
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
webhooks in `whatsapp.ts`; ADR `docs/adr/0003-whatsapp-cloud-api.md`). Config:
`envConfig().whatsapp` — the Phone Number ID per environment (public) and the template name /
languages. Without the number id, `WhatsAppAccessToken` or `WhatsAppAppSecret` the channel reports
unavailable everywhere (`channelAvailability`) and a send fails `not configured: set …`.

- Inside the 24-hour customer-service window (the person wrote to us) a free-form text; outside
  it the approved utility template `academy_update` (EN + AR), body:
  `New message from {{1}}: {{2}}` — {{1}} academy name, {{2}} the notification text (one line).
- Consent as for SMS: preferences, the marketing second layer, the CRM contact blocker for lead
  messages, and STOP / إيقاف from the number stops every WhatsApp message from that academy
  (confirmed once) until START. `whatsapp_contacts` keeps the window and opt-out per SHA-256.
- Webhook: callback `https://<api host>/notifications/webhooks/whatsapp`, verify token =
  `WhatsAppWebhookVerifyToken`, subscribe to `messages`. Statuses `delivered` / `read` / `failed`
  update the delivery and publish `delivery-updated` (read → opened).
- **Marketing (048 Phase 2, ADR 0020).** WhatsApp is a campaign channel. Promotions (category
  `marketing`, and CRM lead messages with purpose `marketing`) outside the 24-hour window use a
  second approved template in the **Marketing** category, `academy_promotion` (EN + AR; name in
  `env-config` `whatsapp.marketingTemplateName`), same body shape `New message from {{1}}: {{2}}`
  — never the utility template. Every promotional text ends with the STOP line. A STOP from the
  number sets `whatsapp_contacts.opted_out_at` and, for an account holder, publishes
  `inbound-keyword` (channel `whatsapp`) so marketing appends the opt-out. One WhatsApp message
  is one billable unit (`deliveries.units = 1`). A marketing WhatsApp never falls back to SMS /
  email (a fallback would skip that channel's consent).
- **Receipt wait and fallback (13.2, durable since 14.15).** A synchronous bounce falls back to SMS →
  email at once (`withFallback`). A transactional WhatsApp the provider accepted (`sent`) starts the
  `whatsapp-delivery` workflow in the same transaction (`workflows.ts`, `@academorix/workflows`, ADR
  0030): it waits up to 10 minutes for Meta's receipt (the status webhook completes the wait).
  Delivered / read ends it; `failed` (e.g. not on WhatsApp) or no receipt in 10 minutes runs SMS →
  email on the same delivery row (each failed hop is an attempt line). Runs show in Settings →
  Background processes (`GET /notifications/workflows/runs`, `…/:id`, `POST …/:id/retry`,
  `…/:id/cancel`); the `notifications-workflows` cron (1 min) wakes the waits, retries, sweeps and
  purges finished runs after 30 days.
- `whatsappStatus` (internal GET `/internal/notifications/whatsapp-status`) tells marketing
  whether the channel can send in this environment (the number id and both secrets set).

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
  `TwilioAccountSid`, `TwilioAuthToken` — names only, a human sets each value.
- **BYO** (the academy's account): credentials are encrypted with the `ProviderCredentialKey`
  keyring (AES-256-GCM, AAD = tenant + provider) in `provider_credentials`. Moving them to the
  settings service's `secret` keys waits on settings exposing an internal `writeSecret` (it has
  `readSecret` only today). They are never returned, logged or audited.
- Marketing intents (category `marketing`) reach a channel only with an opt-in in
  `marketing_consents` (kept in step by marketing) — the second consent layer.
- Webhooks: `POST /notifications/webhooks/sms/:provider/:tenantId`, signature-verified with that
  academy's (or the managed) credentials. Status → the delivery row + `delivery-updated`;
  STOP / إيقاف / توقف / الغاء → `inbound-keyword` (marketing appends the opt-out) and one
  confirmation (Twilio answers its own English keywords itself).
- Each SMS delivery records `provider`, `account_model`, `units` (segments) and a SHA-256 of the
  number (`to_hash`, for STOP matching) — never the number.
- **One send path** (`core.ts` `sendSmsText`): deliveries, daily digests, CRM lead messages and
  marketing tests all go through it — not set up / unverified / paused ⇒ `skipped`; a BYO auth
  failure pauses the channel and tells the admin.
- **Digests** on SMS / WhatsApp are one short text per recipient × send time (`digestText`).
- **CRM lead messages** (`lead-messages.ts`, people's `lead-message-requested`) on SMS and
  WhatsApp: only leads with a valid mobile number; a marketing purpose appends the STOP line; a
  lead has no account, so a STOP to the SMS number is kept as a SHA-256 in `sms_opt_outs`
  (per academy; START lifts it) and every lead SMS skips such a number.
- Per-academy availability (`channelAvailability`): SMS once the provider is `verified`, WhatsApp
  once Academorix's number is configured. `CHANNEL_INFO[ch].available` is only the default when
  no per-academy value is passed (SMS / WhatsApp: false).

## Provider fakes, recorded inbox and webhook replay (ADR 0028)

`encore test`: `fakeSms()`, `fakeEmail()`, `fakePush()` (`providers/fake-*.ts`) and
`overrideWhatsAppProvider()` swap the provider at its registry; each records typed sends and offers
`assertSent` / `assertNotSent` / `assertSentCount` / `assertNothingSent` / `sent()` / `failNext` /
`failWhen`. Call `afterEach(restoreAllFakes)` (`services/lib/fakes`) once per test file. The same
fakes exist for Stripe (`money/commerce/fake-stripe.ts`), subscription billing
(`platform/tenancy/fake-billing.ts`), AI (`platform/ai/fake-ai.ts`), file scanning
(`platform/files/fake-scan.ts`), Footbar (`coaching/wearables/fake-footbar.ts`) and calendar sync
(`academy/calendar-sync/fake-calendar.ts`).

PR preview (Encore ephemeral environment): every registry answers its `fake` provider (no secret,
nothing real is sent) and email / SMS / WhatsApp / push are stored in `test_outbox`. All guarded by
`X-Seed-Key` (the preview's `SeedKey`), `not_found` outside `encore test` / previews:

| Endpoint | Method | Path | Purpose |
| --- | --- | --- | --- |
| `testInbox` | GET | `/ops/test/inbox?channel=&to=&tenantId=&limit=` | the recorded messages, newest first |
| `clearTestInbox` | POST | `/ops/test/inbox/clear` | forget them (one academy or all) |
| `testReplayFixtures` | GET | `/ops/test/replay` | the replayable provider callbacks and their parameters |
| `testReplay` | POST | `/ops/test/replay` | post one recorded callback (signed with the preview's test secret) to its real webhook route |

Playwright reads them through `tests/e2e/support/preview.ts` (`PREVIEW_API_URL`, `PREVIEW_SEED_KEY`).
The seeded demo academy is the existing `POST /ops/seed-demo` (`bash tools/scripts/seed-env.sh preview --pr <n>`).
