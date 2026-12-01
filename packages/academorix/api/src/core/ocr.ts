/*
 * Document scans (row 12.13, ADR 0024, services/academorix/insights/ocr): a clean platform/files upload is
 * read for one kind (passport, ID card, visa, certificate, invoice, receipt) and the person who
 * uploaded it reviews every field before anything is written. A scan is the submitter's alone —
 * anyone else gets `not_found`. Values follow the contract formats: dates `YYYY-MM-DD`, countries
 * alpha-3, money integer minor units as a string. Fields below the confidence threshold carry an
 * `issue` and need a look before confirming.
 */

import type { Idempotent } from "./idempotency";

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

/**
 * The scan kind a document record's type is read as, or null when the reader can't help
 * (CVs, contracts, consent forms). Athlete types (`emirates_id`, `gcc_id`, `birth_certificate`)
 * and staff types (`work_permit`) map onto the nearest contract kind.
 */
export function ocrKindForDocument(type: string | null | undefined): OcrKind | null {
  switch (type) {
    case "passport":
      return "passport";
    case "national_id":
    case "emirates_id":
    case "gcc_id":
      return "national_id";
    case "visa":
    case "work_permit":
      return "visa";
    case "certificate":
    case "birth_certificate":
      return "certificate";
    default:
      return null;
  }
}

/** What a reviewed identity or certificate scan fills on a document record. */
export interface OcrDocumentFill {
  /** The full number as read (the record's owner masks it on every read). */
  number?: string;
  issuedOn?: string;
  expiresOn?: string;
  /** A certificate's title. */
  title?: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The record fields a reviewed scan fills — only what was read and is well-formed: an issue
 * date never in the future, an expiry after the issue date. The form keeps every other value.
 */
export function ocrDocumentFill(job: Pick<OcrJob, "fields">, todayIso: string): OcrDocumentFill {
  const out: OcrDocumentFill = {};
  const number = (ocrValue(job, "document_number") ?? ocrValue(job, "reference"))
    ?.replace(/[\s-]/g, "")
    .toUpperCase();
  if (number && /^[A-Z0-9]{4,40}$/.test(number)) out.number = number;
  const issued = ocrValue(job, "issued_on");
  if (issued && ISO_DAY.test(issued) && issued <= todayIso) out.issuedOn = issued;
  const expires = ocrValue(job, "expiry_date") ?? ocrValue(job, "expires_on");
  if (expires && ISO_DAY.test(expires) && (!out.issuedOn || expires > out.issuedOn))
    out.expiresOn = expires;
  const title = ocrValue(job, "title")?.trim();
  if (title && title.length >= 3) out.title = title.slice(0, 120);
  return out;
}
