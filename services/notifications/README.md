# notifications

Intents → `shouldDeliver` (the recipient's preferences over the academy's defaults: channel
matrix, per-child pauses, quiet hours, instant / digest, mandatory categories) → an inbox row
(deduped on recipient + `dedupeKey`) and one delivery row per channel → sent now, at the end of
quiet hours, or in the daily digest. Failed deliveries retry on the domain's `RETRY_POLICY`
(1m → 5m → 30m → 2h, 5 attempts).

**Channels.** in-app (the inbox) · email via Resend (`ResendApiKey`; missing ⇒ on Encore's local
cloud the email goes to the Mailpit container — read it at http://localhost:8025, `MAILPIT_URL`
overrides, local only — elsewhere logged redacted and the delivery marked `skipped`; `encore test` never sends) rendered from `@academorix/emails` (payment-due, payment-failed,
session-change, digest, announcement) · push via Expo (`ExpoAccessToken` optional; dead tokens
revoked) · SMS through the academy's provider — Unifonic or Twilio behind one port
(`providers/`), see below · WhatsApp stub (`skipped`). Recipient email
addresses come from `identity.contacts` (internal, added for this service) at send time and are
never stored here.

| Endpoint                                                    | Method      | Path                                                                          | Gate                                                                |
| ----------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `notifications` / `notificationCounts`                      | GET         | `/notifications[/counts]`                                                     | self                                                                |
| `markNotifications`                                         | POST        | `/notifications/mark`                                                         | self (ids or "all")                                                 |
| `actOnNotification`                                         | POST        | `/notifications/:id/act`                                                      | self; Pay only navigates                                            |
| `notificationPreferences` / `updateNotificationPreferences` | GET / PATCH | `/notifications/preferences`                                                  | self; locked mandatory cells refuse                                 |
| `registerPushDevice`                                        | POST        | `/notifications/push-devices`                                                 | self; Expo token                                                    |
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
`notifications-digests` (15 min). Secrets: `ResendApiKey`, `ExpoAccessToken` (optional).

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
  keyring (AES-256-GCM, AAD = tenant + provider) in `provider_credentials` — INTEGRATION(049):
  replaced by the settings service's `secret` keys. They are never returned, logged or audited.
- Marketing intents (category `marketing`) reach a channel only with an opt-in in
  `marketing_consents` (kept in step by marketing) — the second consent layer.
- Webhooks: `POST /notifications/webhooks/sms/:provider/:tenantId`, signature-verified with that
  academy's (or the managed) credentials. Status → the delivery row + `delivery-updated`;
  STOP / إيقاف / توقف / الغاء → `inbound-keyword` (marketing appends the opt-out) and one
  confirmation (Twilio answers its own English keywords itself).
- Each SMS delivery records `provider`, `account_model`, `units` (segments) and a SHA-256 of the
  number (`to_hash`, for STOP matching) — never the number.
