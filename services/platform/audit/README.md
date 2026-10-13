# audit

The append-only, hash-chained audit log. Services publish `audit-recorded` v1
(`events.ts`); the `audit-append` subscription seals each event onto its tenant's chain with
`@academorix/audit`'s `sealEvent` (the head row is locked per append, so `seq` has no gaps;
`dedupeKey` makes redelivery a no-op).

| Endpoint           | Method | Path                                   | Auth | Notes                                                                                                      |
| ------------------ | ------ | -------------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------- |
| `auditLog`         | GET    | `/audit/log`                           | yes  | `audit.view`; filters allow-listed; cursor; redacted for the caller; scope-filtered                        |
| `recordHistory`    | GET    | `/audit/history/:targetType/:targetId` | yes  | a record's events (an athlete's include their records)                                                     |
| `revealAuditEvent` | POST   | `/audit/reveal`                        | yes  | `audit.reveal_pii` / `audit.reveal_special`; needs a reason; audited as `record.viewed`; `Idempotency-Key` |
| `verifyAuditChain` | POST   | `/audit/verify`                        | yes  | re-verifies the whole tenant chain and records the result on the head                                      |

`audit_events` rejects UPDATE, DELETE and TRUNCATE by trigger (the owner role included) and
has no migration-bypass policy. `audit_heads` anchors the last seq + hash, so a deleted tail
is caught even though the remaining links still verify.
