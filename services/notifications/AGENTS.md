# notifications — agent notes

- Producers never send: they publish a typed event (or call `emitIntents`) and this service
  decides per channel with the domain's `shouldDeliver`. Mandatory / urgent rules are the domain's.
- Never log an email address, push token or provider key: adapters redact to a hash / code.
- Email addresses are fetched per send from identity and not stored.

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
