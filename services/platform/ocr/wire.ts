// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header } from "encore.dev/api";

/*
 * The shapes the ocr endpoints answer with and take (the typed client names each of them, so they
 * keep their names). `OcrJobWire` carries the extracted values: only the submitter reads it, and
 * nothing here is ever logged, audited or published.
 */

export interface OcrFieldWire {
  key: string;
  /** text | date | country | sex | currency | money */
  type: string;
  required: boolean;
  /** Dates ISO `YYYY-MM-DD`, countries alpha-3, money integer minor units as a string. */
  value: string | null;
  confidence: number;
  /** high | medium | low */
  band: string;
  /** engine | mrz | user */
  source: string;
  /** missing | low_confidence | invalid_format | mrz_mismatch | mrz_check_failed | totals_mismatch */
  issue: string | null;
}

export interface OcrJobWire {
  id: string;
  kind: string;
  /** queued | processing | needs_review | confirmed | discarded | failed | expired */
  status: string;
  /** not_configured | file_unavailable | engine_error, when failed */
  failureReason: string | null;
  fileId: string;
  fields: OcrFieldWire[];
  attention: { key: string; issue: string }[];
  canConfirm: boolean;
  createdAt: string;
  reviewDueAt: string | null;
}

export interface EditFieldRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  key: string;
  /** The corrected value in the contract's format; null clears it. */
  value: string | null;
}

export interface TransitionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

export interface ConfirmedOcrJob {
  jobId: string;
  kind: string;
  fileId: string;
  submittedBy: string;
  /** Full values, sensitive ones included: the owner writes its record and masks on its reads. */
  fields: { key: string; value: string | null; source: string }[];
}
