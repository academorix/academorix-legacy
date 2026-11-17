<!--
Academorix file contract:
Purpose: what the ocr module of platform/ocr is for, what it holds, its endpoints and permissions, and the personal data it touches.
Boundary: generated from the reviewed module map and the module's files by tools/scripts/module-readmes.mjs; change the map or the code, then run it again.
Runtime: none (documentation read by agents and reviewers).
Governing contract: docs/plans/member-standard-2026-11.md (section 3).
-->

# ocr

Document processing: reads a clean platform/files upload (passport, ID, visa, certificate, invoice, receipt) into fields with a confidence through the Textract engine adapter, holds them for the submitter to review, correct and confirm, and purges them on a schedule.

## What it holds

- actions: 5 files
- queries: 1 file
- events: 1 file
- listeners: 2 files
- services: 2 files
- drivers: 1 file

## Endpoints and permissions

| Endpoint | Kind | Request | Permission |
|---|---|---|---|
| `confirmed-fields` | action |  |  |
| `discardJob` | action | `PUT /ocr/jobs/:id/discard` | `member` |
| `editField` | action | `PATCH /ocr/jobs/:id/fields/:key` | `member` |
| `ocr-sweep` | action |  |  |
| `review-job` | action |  |  |
| `getJob` | query | `GET /ocr/jobs/:id` | `member` |

The table lists the endpoints declared in this module's per-action files. An endpoint declared by a hand-written file stays at the service root (Encore names a client type by the directory that declares it): see the service's `README.md`.

## Personal data (PII)

Rows of the service's `AGENTS.md` PII table that this module holds:

| Document image | `platform/files` only | read per job, never copied here |

| Extracted identity fields (name, DOB, document number, nationality, expiry) | `ocr_fields` | the submitter during review; the owning service once, internally; deleted at once on discard; purged 30 days after a terminal status (`ocr-sweep` cron) |

| Invoice / receipt / certificate fields | `ocr_fields` | same |

| Job (kind, file id, submitter, status, failure reason) | `ocr_jobs` | ids and codes only |
