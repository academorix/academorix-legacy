# notifications — agent notes

- Producers never send: they publish a typed event (or call `emitIntents`) and this service
  decides per channel with the domain's `shouldDeliver`. Mandatory / urgent rules are the domain's.
- Never log an email address, push token or provider key: adapters redact to a hash / code.
- Email addresses are fetched per send from identity and not stored; SMS numbers from people
  (`contactPhones`), the same way.
- SMS goes only through `providers/` (the port). Never log a number, a body or a credential; a
  provider error is its code (`ProviderError.providerCode`). WhatsApp the same, through
  `providers/whatsapp.ts` only.
- Public webhooks verify a signature before reading anything (Svix for Resend, X-Hub-Signature-256
  for Meta, per-provider for SMS); a missing secret answers 503 and logs an error.

- Match Day alerts (`match-notices.ts`) follow competition's `match-events` (ids only); who gets
  what is the pure `matchIntents` in `@academorix/domain`. Goal / full-time alerts need
  `match.goalPush` and the member's "Live match alerts"; injury notices `match.live`. Only the
  scorer's own guardians get a child's name.

## PII

| Data                               | Table                          | Class                | Notes                                                                |
| ---------------------------------- | ------------------------------ | -------------------- | -------------------------------------------------------------------- |
| Expo push tokens                   | `push_devices.token`           | pii (device address) | revoked on DeviceNotRegistered                                       |
| Browser push subscriptions (endpoint + keys) | `push_devices.token` (`webpush:…`, platform `web`) | pii (device address) | revoked on 404 / 410 and on console sign-out; endpoint limited to known push services |
| Notification titles / bodies       | `notifications`                | internal             | ids and amounts in `data`; no card data                              |
| "Let AI draft this" hint (`ai.hints`, off) | `notifications.ai` (kind, capability, public record id) | internal | attached at delivery only when `assistant.aiHintAllowed` says yes (flag, academy AI on, the recipient's grants, the child's AI consent; never safeguarding / medical / emergency); shown in the inbox only while the flag is on and the reader keeps "Suggest AI on tasks"; never in push, email, SMS or WhatsApp (`ai-hints.test.ts`) |
| Preferences, quiet hours, timezone | `preferences`                  | internal             | per user                                                             |
| Guardian ↔ athlete links           | `guardian_links`               | internal             | read model of people.guardian-linked                                 |
| Announcement recipients            | `announcements.recipient_ids`  | internal             | user uuids resolved at send time                                     |
| Recipient email addresses          | —                              | pii                  | read from identity per send, never stored                            |
| Background jobs (20.14)            | `background_jobs`              | internal             | starter user id, label, counts, failure reason; read by starter only |
| Announcement audience label        | `announcements.audience_label` | public               | scope / team names only ("Guardians in U12")                         |
| Recipient / author display names   | —                              | pii                  | identity per read (delivery log, feed, preview sample), never stored |
| SMS numbers                        | `deliveries.to_hash`           | internal             | SHA-256 only; numbers read from people per send, never stored        |
| BYO provider credentials           | settings `secret_values` (`notifications.providers.sms.<provider>.credentials`); former `provider_credentials` rows moved on first use | secret | sealed by settings under the academy data key; read only by this module (`settings.moduleSecret`); write-only, never returned or logged |
| Suppressed email addresses         | `email_suppressions.to_hash`   | internal             | SHA-256 only (Resend hard bounce / complaint), per academy           |
| Match alerts (Match Day, `match-notices.ts`) | `notifications`        | internal             | goal / full time to opted-in families with no child's name; the one named push (first name) to the scorer's own guardians; injury flags to medical staff + the child's guardians, no name or detail, never broadcast |
| "Live match alerts" choice         | settings `notifications.match.liveAlerts` (user scope) | internal | the member's own opt-in; off by default                       |
| WhatsApp numbers                   | `whatsapp_contacts.to_hash`, `deliveries.to_hash` | internal | SHA-256 only; window + STOP state; numbers read from people per send |
| Marketing consent read model       | `marketing_consents`           | internal             | user id × channel × value; kept in step by marketing                  |
| Short links (row 20.21)            | `short_links`, `short_link_scans` | internal          | target URL on an Academorix host only; scans are (code, UTC day) counts — no IP, UA, device or user |
| Academy notification wording (2.47) | `notification_template_overrides` | internal          | academy-written copy + editor user id; `{{variables}}` limited to the per-key allow-list in `copy.ts` (no contact details); audit records ids / status / version, never the copy |

Inbound WhatsApp replies (backlog 13.6): a plain reply publishes `whatsapp-inbound` v1 (sender user id + the sender's
own text, never a number or hash) for the academy that last messaged the number; `comms/messaging` appends it to the
sender's latest direct thread (inherits members, guardian copy and retention; never opens a thread).

Short links (row 20.21): `short-links.ts`. SMS and WhatsApp text get a 30-day `go.academorix.com` link to the
notification's screen; email never does (owner decision). A `payments.payment_due` reminder links to commerce's hosted
pay page instead (row 2.59, `reminderPayLink`, minted per send): e-mail carries it whole, SMS / WhatsApp shorten it with
the pay link's own expiry. That short link's target holds the pay token, so treat a reminder's short link as the credential. `GET /go/:code` is public; its one cross-academy read
(`tenantOfCode`) sets the bypass clause for a single `SELECT tenant_id`, then the redirect runs in withTenant.
