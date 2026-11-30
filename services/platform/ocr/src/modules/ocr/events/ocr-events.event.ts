// Academorix file contract:
// Purpose: Declares the two at-least-once topics, ocr-job-queued (the extraction work queue) and ocr-extraction-confirmed (read by the owning service), with their versioned id-only payloads.
// Boundary: what ocr-events.event declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * `ocr.job-queued` v1 — OCR's own work queue: a submitted job waits for its extraction
 * (`extract.ts`). Ids only.
 */
export interface OcrJobQueuedV1 {
  version: 1;
  tenantId: string;
  jobId: string;
  occurredAt: string;
}

export const ocrJobQueued = new Topic<OcrJobQueuedV1>("ocr-job-queued", {
  deliveryGuarantee: "at-least-once",
});

/*
 * `ocr.extraction-confirmed` v1 (ADR 0024 decision 4): the submitter confirmed a job's fields.
 * The owning service (finance receipts, documents, staff credentials, athlete identity) reads the
 * values through `/internal/ocr/jobs/confirmed`. Ids and kind only — never a field value.
 */
export interface OcrExtractionConfirmedV1 {
  version: 1;
  tenantId: string;
  jobId: string;
  /** passport | national_id | visa | certificate | invoice | receipt */
  kind: string;
  /** The confirm request's Idempotency-Key, so the owner can tie the record to the request. */
  correlationId: string;
  occurredAt: string;
}

export const ocrExtractionConfirmed = new Topic<OcrExtractionConfirmedV1>(
  "ocr-extraction-confirmed",
  { deliveryGuarantee: "at-least-once" },
);
