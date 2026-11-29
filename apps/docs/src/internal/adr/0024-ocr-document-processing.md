# 0024 — OCR / document processing: `services/platform/ocr`, Amazon Textract behind a neutral adapter, every result reviewed by a person

- Status: Proposed
- Date: 2026-10-17
- Deciders: the owner (REMAINING-TASKS 12.13, console UX gap analysis §78–80)
- Builds on: ADR 0004 (files + malware scan, SigV4 over fetch), ADR 0007 (AI engine), ADR 0010 (placement),
  ADR 0012 (identity verification)

## Context

Staff and families retype what is already printed on a document: passport, national ID and visa details
for athlete and staff records, certificate details for staff credentials, supplier and totals for expense
invoices and receipts. Row 12.13 asks for a document-processing service that reads these, shows how sure
it is about each field, and lets a person review before anything is saved.

Two existing decisions constrain it. ADR 0007 keeps documents and identity numbers away from language
models, so OCR is **not** an AI-engine capability. ADR 0012 keeps identity _verification_ (is this person
who they claim) at a KYC vendor; OCR only _reads_ a document a member already holds and proves nothing.

## Decision

1. **Placement.** One Encore service, `services/platform/ocr` (os tier: a second Figentra product reads
   invoices and passports verbatim), own database, in the one Encore app. The pure contract — kinds, field
   specs, confidence bands, review rules, job statuses, the ICAO 9303 MRZ parser and the provider
   interface — lives in `packages/academorix/domain/src/document-processing` (used by the service and by
   the review screens).
2. **Engine: Amazon Textract, eu-west-1, behind `DocumentExtractionProvider`.** `AnalyzeID` for passports,
   ID cards and visas, `AnalyzeExpense` for invoices and receipts, `AnalyzeDocument` (queries) for
   certificates. Called with SigV4 over `fetch` like the scan client of ADR 0004 — no AWS SDK. Credentials
   are `secret("OcrAwsAccessKeyId")` / `secret("OcrAwsSecretAccessKey")` for an IAM user limited to those
   three Textract actions, values set by a human; unset means jobs fail with a clear "not configured"
   state naming the secrets. A deterministic fake adapter backs tests (no credential in any test). The
   adapter returns Academorix field keys with a 0–1 confidence and never a raw Textract payload.
3. **Our own checks raise or lower confidence.** The machine-readable zone is parsed and its check digits
   verified (`parseMrz`); a field that disagrees with a valid MRZ is dropped to low confidence and
   flagged. Invoice / receipt totals are integer minor units and `subtotal + tax = total` is checked.
4. **A person always reviews.** A job ends `needs_review`, never straight in a product record. The review
   sheet pre-fills every field, marks the ones that need attention (missing required, below 0.9
   confidence, or failing a check) and the member confirms or edits each one; an edited field becomes
   `source: "user"`, confidence 1. Identity kinds can never be confirmed with an unresolved field.
   Confirming emits `ocr.extraction-confirmed` v1 (ids, kind, tenant, correlation id — no field values);
   the owning service (`money/finance` receipts, `care/documents`, staff credentials, athlete identity)
   reads the confirmed fields through an internal endpoint and writes its own record. OCR never writes a
   product record.
5. **Statuses:** `queued → processing → needs_review → confirmed | discarded`, plus `failed` (retry
   re-queues) and `expired` (not reviewed in 7 days). Transition table in the contract.
6. **Flow.** The client uploads through `platform/files` (private bucket, malware scan, ADR 0004). Only a
   `clean` file can be submitted: `POST /ocr/jobs` with the file id and kind, `Idempotency-Key` required.
   A pub/sub subscription runs the extraction; the file bytes are read through `files` and never copied
   into OCR's storage.
7. **Tenancy.** `ocr_jobs` and `ocr_fields` carry `tenant_id`, RLS ENABLE + FORCE, every query under
   `withTenant`. A job is readable by its submitter and by members with the owning feature's permission
   (passed by the owning service when it reads the result). A cross-tenant miss is `notFound`.
8. **No faces, no biometrics.** The portrait on an ID is never extracted or stored; a child's document is
   uploaded by a guardian or staff member, never asked of the child.

## PII (goes into the service's `AGENTS.md`)

| Data | Where | Notes |
| --- | --- | --- |
| Document image | `platform/files` only | OCR reads it per job and never stores a copy; Textract does not retain it (no opt-in to AWS AI improvement; the AWS Organizations AI opt-out policy is an owner action) |
| Extracted identity fields (name, DOB, document number, nationality, expiry, MRZ) | `ocr_fields`, until the job is confirmed / discarded / expired + 30 days, then purged | the submitter during review; document numbers are masked to the last 4 in every other read; the owning service receives the full value once, internally |
| Invoice / receipt fields (supplier, number, dates, amounts) | `ocr_fields`, same retention | the submitter and `expenses.view` |
| Certificate fields (holder, issuer, title, dates, reference) | `ocr_fields`, same retention | the submitter and console staff |
| Audit | `platform/audit` | job id, kind, field count, confidence band counts — never a value |

## Consequences

- New sub-processor: Amazon Textract (AWS, existing account, eu-west-1 — in-region, ADR 0007 residency).
  The DPA / privacy-policy rows follow the AI ones; DPO review stays open.
- **Arabic script is not read.** Textract recognises Latin script only. Passports, visas and the Emirates
  ID back carry a Latin MRZ, so identity kinds work; an Arabic-only invoice or certificate comes back
  with low-confidence or missing fields and the member types them. This is shown, not hidden.
- The first slice is this ADR plus the domain contract (`document-processing`) with tests; the service,
  the Textract adapter, the review sheets (console + app) and the owner integrations follow
  (REMAINING-TASKS 12.13).

## Revival trigger

Revisit the engine if Arabic-script documents become a main use (an Arabic-capable OCR engine, or a
vision model under a separate decision that amends ADR 0007 decision 3), or if Textract's cost per page
exceeds what the plans include.
