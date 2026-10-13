# audit — agent notes

- Publish, never write: other services import only the `auditRecorded` Topic from
  `audit/events.ts` and publish from their own `audit-publish.ts`.
- Tenant, scope and actor on an event come from the publisher's AuthData.
- Redaction happens here, before a view leaves the service; clients never hold raw values
  they may not see.
- Never add an UPDATE path. Corrections are new events.

## PII

| Data                                        | Table                | Class                                                 | Notes                                                                                          |
| ------------------------------------------- | -------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Before / after values of changed fields     | `audit_events.event` | per field (`public` / `internal` / `pii` / `special`) | masked unless `audit.reveal_pii` / `audit.reveal_special`; reveals are audited                 |
| Actor name, target label (may name a child) | `audit_events.event` | pii                                                   | readers with `audit.view`                                                                      |
| IP / user-agent                             | `audit_events.event` | —                                                     | only salted hashes; not collected yet (publishers send null until a pepper secret is declared) |
| Free-text reasons                           | `audit_events.event` | pii / special on special-category targets             | masked on safeguarding / medical targets                                                       |
