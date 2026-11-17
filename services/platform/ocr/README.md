# ocr

Reads a passport, ID, visa, certificate, invoice or receipt into fields with a confidence, for a
person to review and confirm (row 12.13, ADR 0024).

| Endpoint | What |
| --- | --- |
| `POST /ocr/jobs` | submit a clean platform/files upload of mine (`Idempotency-Key`) |
| `GET /ocr/jobs/:id` | status, fields (value, confidence band, source, issue), what needs attention |
| `PATCH /ocr/jobs/:id/fields/:key` | correct one field |
| `PUT /ocr/jobs/:id/confirm` | confirm; publishes `ocr-extraction-confirmed` v1 |
| `PUT /ocr/jobs/:id/discard` | discard; values deleted at once |
| `PUT /ocr/jobs/:id/retry` | re-queue a `failed` job (`Idempotency-Key`) |
| `POST /internal/ocr/jobs/confirmed` | the owning service reads a confirmed job's values |

Flow: `submitJob` → `ocr-job-queued` → `extract.ts` (files bytes → engine adapter →
`processExtraction`) → `needs_review` → confirm / discard. Statuses and transitions are the
contract's (`canTransitionOcrJob`).

Daily cron `ocr-sweep` (`retention.ts`): a review open past its 7-day window becomes `expired`; the
extracted values of a job confirmed / discarded / expired 30 days ago are deleted.

Engine: Amazon Textract in eu-west-1 (`textract.ts`, SigV4 over `fetch` via `lib/sigv4.ts`) —
`AnalyzeID` for passports / ID cards / visas, `AnalyzeExpense` for invoices / receipts (amounts to
integer minor units), `AnalyzeDocument` queries for certificates. It runs only when
`OcrAwsAccessKeyId` / `OcrAwsSecretAccessKey` are set; otherwise jobs fail `not_configured` and the
log names the secrets. Numeric dates are read day-first and a reinterpreted date or a currency-less
amount is always sent to review.

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the three
generated endpoints). `node tools/scripts/gen-service.mjs platform/ocr` turns it into `encore.service.ts`, `db.ts`,
`orm.ts`, `cache.ts`, `audit-publish.ts`, `erasure.ts` and `api.ts`; add `--check` to verify them (exit 1 if one is
stale, missing or edited by hand). These seven files are generated: edit the declaration, never them. The handlers
of `getJob`, `editField` and `discardJob` are in `scans.ts`, the wire types in `wire.ts`; `submitJob` (`submit.ts`),
`confirmJob` / `retryJob` (`review.ts`) and `confirmedFields` (`internal.ts`) are written by hand.

Not built yet: the review sheets (console + app), and the owner integrations (finance receipts,
documents, staff credentials, athlete identity).
