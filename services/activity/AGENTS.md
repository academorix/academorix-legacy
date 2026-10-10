# activity — agent notes

- A record is `type + public id`. Never read another service's tables or call it to check a
  record: the console only shows Activity on a record the caller already opened.
- Record types come from `RECORD_TYPES` (`@academorix/domain`). Never add a medical,
  safeguarding or incident type — those records have their own restricted access rules.
- A comment body never goes into the audit log, a log line, an event or a notification.
- The QR signing key is `secret("RecordQrSigningKey")`; a human sets the value. Never write it.

## PII

| Data                                         | Table                 | Class    | Notes                                                                  |
| -------------------------------------------- | --------------------- | -------- | ---------------------------------------------------------------------- |
| Comment body (may name a child or a parent)  | `activity_comments`   | personal | `console.workspace` readers only; cleared on delete; never logged or audited |
| Author / mentioned names + user ids          | `activity_comments`   | personal | display names as signed in                                             |
| Attachment metadata (file id, name, type)    | `activity_comments`   | personal | the bytes stay in files (private bucket, signed URLs)                  |
| Reactions (user id × emoji)                  | `activity_reactions`  | internal |                                                                        |
| Display ids (record id ↔ sequence number)     | `record_refs`         | internal | no personal data                                                       |
| QR tokens (issuer name, record id)           | `record_qr_tokens`    | internal | the token itself carries neither                                       |
