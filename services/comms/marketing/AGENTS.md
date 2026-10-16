# marketing — agent notes

- Never send directly: hand recipient × channel intents to notifications (`deliverMarketing`)
  with `dedupeKey = mkt:<sendId>`. The `sends` row (UNIQUE campaign × occurrence × user ×
  channel) is the idempotency unit; never insert a second row for a pair.
- Consent is appended, never edited (`appendConsent`; the table has an append-only trigger).
  Every append is mirrored to notifications (`syncMarketingConsent`) in the same flow.
- Recipients come from people's `marketingRecipients` only — never build an audience from
  athletes directly; minors are excluded there.
- Personalisation is closed over `PERSONALISATION_FIELDS` (`@academorix/domain`). Never add a
  child's name, date of birth or any medical / safeguarding detail as a field.
- No address, number, IP address or message body per recipient is stored here; results are
  counts and statuses.
- Templates are versioned: every change to a template's name, channels or content appends a
  `template_versions` row (append-only trigger) and `templates.version` points at the current
  one; a restore appends a new version, it never rewinds. Archive / unarchive is not a version.
  The preview renders the real email with example values only (never a person's data).
- Settings are `marketing.*` keys (`settings-definitions.ts`), stored by the Settings Service and
  read / written through `settings.ts`; credentials are never
  marketing's (notifications owns the SMS port and its encrypted credentials).
- WhatsApp is a channel like SMS (consent, number on file, STOP line); promotions use the
  Marketing-category template in notifications, never the utility one (ADR 0020).

## PII

| Data                                    | Table                   | Class    | Notes                                                                         |
| --------------------------------------- | ----------------------- | -------- | ----------------------------------------------------------------------------- |
| Consent records (user, channel, value, source, text version, actor, evidence) | `consent_records` | internal | append-only; evidence is free text with "no personal details" guidance; staff with `marketing.view`, the person themself |
| Recipient ids per send, status, reason  | `sends`                 | internal | user ids only; names resolved from identity per read, never stored            |
| Unsubscribe token                       | `sends.unsubscribe_hash` | internal | SHA-256 only; the token itself lives only in the email                        |
| Campaign / template content             | `campaigns`, `templates` | public  | the academy's own words; allow-listed placeholders, no child data            |
| Template version history                | `template_versions`     | public   | append-only copies of the academy's own template words; the saver's user id   |
| Audience filters                        | `audiences`, `campaigns.audience` | internal | ids and enums; a single send lists ≤ 10 user ids                    |
| Automation content + enrolments (user id, state, due time) | `automations`, `automation_enrolments` | internal | user ids only; content is the academy's own words (allow-listed placeholders) |
| Recipient first name, language, team    | —                       | pii      | read from people at send time to personalise, never stored                    |
| Website form fallback (form kind, visitor name / email / answers, attempts) | `website_leads` | pii | global by design (no tenant, no RLS): written only by the public `submitWebsiteLead`, read only by the retry job; deleted once emailed to the team inbox, purged after 30 days; logs carry only kind + short ref |
| Conversions (user id, campaign / send id, kind, source id, amount) | `campaign_conversions` | internal | signup (athlete id) or paid invoice (id + amount) within 14 days of a send, last touch; one row per source event; ids and amounts only, never names; shown only as counts in results |
