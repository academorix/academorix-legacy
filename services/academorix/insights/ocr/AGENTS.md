# ocr — agent guide

Document processing (row 12.13, ADR 0024). The pure contract (kinds, fields, confidence, MRZ, review
rules, statuses) is `packages/academorix/domain/src/core/document-processing`; this service owns storage,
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

## PII

| Data | Where | Notes |
| --- | --- | --- |
| Document image | `platform/files` only | read per job, never copied here |
| Extracted identity fields (name, DOB, document number, nationality, expiry) | `ocr_fields` | the submitter during review; the owning service once, internally; deleted at once on discard; purged 30 days after a terminal status (`ocr-sweep` cron) |
| Invoice / receipt / certificate fields | `ocr_fields` | same |
| Job (kind, file id, submitter, status, failure reason) | `ocr_jobs` | ids and codes only |
