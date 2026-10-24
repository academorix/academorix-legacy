/*
 * Document scans (row 12.13, ADR 0024, services/platform/ocr): a clean platform/files upload is
 * read for one kind (passport, ID card, visa, certificate, invoice, receipt) and the person who
 * uploaded it reviews every field before anything is written. A scan is the submitter's alone —
 * anyone else gets `not_found`. Values follow the contract formats: dates `YYYY-MM-DD`, countries
 * alpha-3, money integer minor units as a string. Fields below the confidence threshold carry an
 * `issue` and need a look before confirming.
 */

interface Idempotent {
  idempotencyKey: string;
}

export type OcrKind = "passport" | "national_id" | "visa" | "certificate" | "invoice" | "receipt";

export type OcrJobStatus =
  | "queued"
  | "processing"
  | "needs_review"
  | "confirmed"
  | "discarded"
  | "failed"
  | "expired";

export interface OcrField {
  key: string;
  /** text | date | country | sex | currency | money */
  type: string;
  required: boolean;
  value: string | null;
  /** 0–1 */
  confidence: number;
  /** high | medium | low */
  band: string;
  /** engine | mrz | user */
  source: string;
  /** missing | low_confidence | invalid_format | mrz_mismatch | mrz_check_failed | totals_mismatch */
  issue: string | null;
}

export interface OcrJob {
  id: string;
  kind: string;
  status: string;
  /** not_configured | file_unavailable | engine_error, when failed */
  failureReason: string | null;
  fileId: string;
  fields: OcrField[];
  attention: { key: string; issue: string }[];
  canConfirm: boolean;
  createdAt: string;
  reviewDueAt: string | null;
}

export interface OcrApi {
  /** `POST /ocr/jobs` — read a clean upload of mine as `kind`. */
  submitOcrJob(input: Idempotent & { fileId: string; kind: OcrKind }): Promise<OcrJob>;
  /** `GET /ocr/jobs/:id` — status, fields with confidence, what needs attention. */
  ocrJob(id: string): Promise<OcrJob>;
  /** `PATCH /ocr/jobs/:id/fields/:key` — correct one field (it becomes source `user`). */
  editOcrField(
    input: Idempotent & { id: string; key: string; value: string | null },
  ): Promise<OcrJob>;
  /** `PUT /ocr/jobs/:id/confirm` */
  confirmOcrJob(input: Idempotent & { id: string }): Promise<OcrJob>;
  /** `PUT /ocr/jobs/:id/discard` — the read is thrown away (its fields deleted at once). */
  discardOcrJob(input: Idempotent & { id: string }): Promise<OcrJob>;
  /** `PUT /ocr/jobs/:id/retry` — re-queue a failed read. */
  retryOcrJob(input: Idempotent & { id: string }): Promise<OcrJob>;
}

/** A field's value by key (null when absent). */
export const ocrValue = (job: Pick<OcrJob, "fields">, key: string): string | null =>
  job.fields.find((f) => f.key === key)?.value ?? null;

/** Still being read: poll until this turns false. */
export const ocrReading = (job: Pick<OcrJob, "status"> | null | undefined): boolean =>
  job?.status === "queued" || job?.status === "processing";
