# files — agent notes

- Never return a bucket URL other than a freshly signed one; never make the bucket public.
- Owner services attach files by id (`attachFiles`) and grant readers; they never read bytes —
  except `providerHandoff` (ADR 0012): commerce forwards a CLEAN `dispute_evidence` file it owns
  to Stripe Files when the academy answers a chargeback, for a caller holding `disputes.manage`.
  The bytes are returned in memory only (never stored or logged); add a purpose to `HANDOFF`
  only with an ADR.

- A file is downloadable only when `clean`; never mark a file clean without a verdict from a `ScanProvider` (`scan.ts`).

## PII

| Data                 | Table   | Class    | Notes                                                                                |
| -------------------- | ------- | -------- | ------------------------------------------------------------------------------------ |
| File names, uploader | `files` | pii      | the bytes (scans, photos, attachments) are in the bucket and may be special category |
| Readers (user ids)   | `files` | internal |                                                                                      |
| Dispute evidence bytes handed to Stripe | none (memory only) | pii | `providerHandoff`: clean `dispute_evidence` files owned by the dispute, `disputes.manage` callers; never stored or logged |
| Scan queue           | `scan_queue` | internal | global by design: tenant / file uuids + object key only; no name, uploader or content |
