# notifications — agent notes

- Producers never send: they publish a typed event (or call `emitIntents`) and this service
  decides per channel with the domain's `shouldDeliver`. Mandatory / urgent rules are the domain's.
- Never log an email address, push token or provider key: adapters redact to a hash / code.
- Email addresses are fetched per send from identity and not stored; SMS numbers from people
  (`contactPhones`), the same way.
- SMS goes only through `providers/` (the port). Never log a number, a body or a credential; a
  provider error is its code (`ProviderError.providerCode`). WhatsApp the same, through
  `providers/whatsapp.ts` only.
- Promotional WhatsApp goes through the marketing-category template only
  (`whatsapp.marketingTemplateName`), never the utility one; a marketing WhatsApp never falls
  back to another channel. Every SMS goes through `sendSmsText` in `core.ts`.
- Public webhooks verify a signature before reading anything (Svix for Resend, X-Hub-Signature-256
  for Meta, per-provider for SMS); a missing secret answers 503 and logs an error.

## PII

| Data                               | Table                          | Class                | Notes                                                                |
| ---------------------------------- | ------------------------------ | -------------------- | -------------------------------------------------------------------- |
| Expo push tokens                   | `push_devices.token`           | pii (device address) | revoked on DeviceNotRegistered                                       |
| Notification titles / bodies       | `notifications`                | internal             | ids and amounts in `data`; no card data                              |
| Preferences, quiet hours, timezone | `preferences`                  | internal             | per user                                                             |
| Guardian ↔ athlete links           | `guardian_links`               | internal             | read model of people.guardian-linked                                 |
| Announcement recipients            | `announcements.recipient_ids`  | internal             | user uuids resolved at send time                                     |
| Recipient email addresses          | —                              | pii                  | read from identity per send, never stored                            |
| Announcement audience label        | `announcements.audience_label` | public               | scope / team names only ("Guardians in U12")                         |
| Recipient / author display names   | —                              | pii                  | identity per read (delivery log, feed, preview sample), never stored |
| SMS numbers                        | `deliveries.to_hash`           | internal             | SHA-256 only; numbers read from people per send, never stored        |
| BYO provider credentials           | Settings Service `secret_values` (`notifications.smsCredentials.<provider>`); legacy `provider_credentials` until moved | secret | sealed under the academy's data key; write-only, plaintext only to this service through `readTenantSecret`, never returned or logged; legacy rows (ProviderCredentialKey) move on first use |
| Academy notification defaults      | Settings Service key `notifications.defaults` (legacy `academy_defaults` until moved) | internal | matrix / modes / quiet hours; cached 30 s per academy |
| Suppressed email addresses         | `email_suppressions.to_hash`   | internal             | SHA-256 only (Resend hard bounce / complaint), per academy           |
| WhatsApp numbers                   | `whatsapp_contacts.to_hash`, `deliveries.to_hash` | internal | SHA-256 only; window + STOP state; numbers read from people per send |
| SMS opt-outs (CRM leads)           | `sms_opt_outs.to_hash`         | internal             | SHA-256 only, per academy; a STOP to the academy's SMS number (START lifts it) |
| Marketing consent read model       | `marketing_consents`           | internal             | user id × channel × value; kept in step by marketing                  |
