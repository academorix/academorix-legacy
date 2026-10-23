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

Engine: `textract.ts`, Amazon Textract in eu-west-1 over SigV4 (`AnalyzeID` for identity kinds,
`AnalyzeExpense` for invoices / receipts, `AnalyzeDocument` queries for certificates). Printed dates
become ISO, amounts integer minor units. It runs once `OcrAwsAccessKeyId` / `OcrAwsSecretAccessKey`
are set (an IAM user limited to those three Textract actions); unset, jobs fail `not_configured`.

Not built yet: the review sheets (console + app) and the owner integrations (finance receipts,
documents, staff credentials, athlete identity).
