# ocr — agent guide

Document processing (row 12.13, ADR 0024). The pure contract (kinds, fields, confidence, MRZ, review
rules, statuses) is `packages/academorix/domain/src/document-processing`; this service owns storage,
endpoints and the engine adapter.

- Tenant and submitter come from `AuthData` only. Both tables: `withTenant` + RLS ENABLE + FORCE.
- A job is its submitter's alone (anyone else: `not_found`). Only a `clean` file the caller uploaded
  can be submitted; the bytes are read per job through `files.fileContent` and never stored.
- A person always reviews: a job ends `needs_review`, never in a product record. OCR never writes
  another service's record; the owner reads a confirmed job via `confirmedFields` (internal).
- Engine adapters return contract field keys only, never a raw engine payload; `processExtraction`
  runs on every result. No faces, portraits or biometrics are extracted.
- Events: `ocr-job-queued` (own work queue), `ocr-extraction-confirmed` v1 — ids and kind only.
- Audit: `ocr_job.submitted / confirmed / discarded / retried` — kind and counts, never a value.
- **Residency gate (owner review 2026-11-15, B2).** Textract runs in eu-west-1, outside the UAE, and a
  document can be a child's passport or Emirates ID. Nothing is sent unless the platform flag
  `documents.ocr.textract` is on (off in every environment, not tenant-overridable, read from the
  flag store): `submitJob` answers `failed_precondition` before anything is stored, `runExtraction`
  builds no engine (`providers.ts` `ocrProvider` / `chooseOcrProvider`) even when both secrets are
  set, and the apps hide the read-details button (`useFlag`). Never bypass it for a provider call.
- Secrets (Textract slice): `OcrAwsAccessKeyId`, `OcrAwsSecretAccessKey`; values set by a human, read
  through `readAppSecret()`.

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `node tools/scripts/gen-service.mjs platform/ocr` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is stale, missing or edited by hand.
  **Never edit those seven files**: change the declaration and run the command.
- Generated endpoints: `getJob`, `editField` and `discardJob`; their handlers are plain functions in `scans.ts`
  (with the shared `loadJob`, `fieldsOf`, `wire`, `assertInReview`), their wire types in `wire.ts`. The order in the
  generated wrapper is fixed: session, input check (`editField`: the 200-character limit), key and replay, one
  transaction (the job must be the caller's own: read from the row there), audit only on a change (`editField`
  records none, as before), and for `editField` the expiry answer after the commit so the expiry sticks.
- Written by hand and listed under `handWritten`: `submitJob` (`submit.ts`: the residency gate first, then a
  cross-service file read inside the replay, the queue event between the commit and the audit line),
  `confirmJob` and `retryJob` (`review.ts`: an event between the commit and the audit line, with the row's `now`),
  `confirmedFields` (`internal.ts`) and `ocrSweepDaily` (`retention.ts`). Never move the residency gate of `submitJob`
  into a generated step. `events.ts`, `extract.ts`, `jobs.ts`, `providers.ts` (the secrets), `textract.ts`,
  `entities.ts` and `migrations/` are never generated. `order.test.ts` pins the order of all the writes.
- What is stored, logged, returned and audited is unchanged by the generated shape: audit lines carry the kind, the
  status words and counts, never a field value; no event carries one.

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Document image | `platform/files` only | read per job, never copied here |
| Extracted identity fields (name, DOB, document number, nationality, expiry) | `ocr_fields` | the submitter during review; the owning service once, internally; deleted at once on discard; purged 30 days after a terminal status (`ocr-sweep` cron) |
| Invoice / receipt / certificate fields | `ocr_fields` | same |
| Job (kind, file id, submitter, status, failure reason) | `ocr_jobs` | ids and codes only |
