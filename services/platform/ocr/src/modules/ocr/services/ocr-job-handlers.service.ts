// Academorix file contract:
// Purpose: Holds the ORM helpers that load a job, list its fields and build the wire shape, plus the handler bodies the generated getJob, editField and discardJob endpoints call.
// Boundary: what ocr-job-handlers.service declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  canTransitionOcrJob,
  confidenceBand,
  editField as editedField,
  OCR_FIELDS,
  reviewState,
  type ExtractedField,
  type OcrDocumentKind,
  type OcrFieldIssue,
  type OcrJobStatus,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";

import type { AuthData } from "../../../../../../lib/auth-data";
import { coded } from "../../../../../../lib/errors";
import type { ActionContext, ActionResult, Em } from "../../../../../../lib/kit/action";
import { OcrFieldRow, OcrJobRow, type OcrJobEntity } from "../../../../entities";
import type { EditFieldRequest, OcrJobWire, TransitionRequest } from "../../../../wire";

/*
 * OCR, the submitter's side (row 12.13, ADR 0024). Tenant and submitter come from AuthData only:
 *
 *   POST  /ocr/jobs                     submit a clean platform/files upload of mine for a kind
 *   GET   /ocr/jobs/:id                 status, fields with confidence, what needs attention
 *   PATCH /ocr/jobs/:id/fields/:key     correct one field (becomes source "user", confidence 1)
 *   PUT   /ocr/jobs/:id/confirm         confirm the fields (identity kinds: every flag resolved)
 *   PUT   /ocr/jobs/:id/discard         throw the read away (its fields are deleted at once)
 *   PUT   /ocr/jobs/:id/retry           re-queue a failed read
 *
 * A job is the submitter's alone; anyone else gets not_found. The owning service reads a
 * confirmed job's full values once through `confirmedFields` (internal) and writes its record.
 *
 * The shared logic of the endpoints, and the handlers of the three the generator writes (getJob,
 * editField, discardJob); their wrappers are in the generated api.ts. submitJob, confirmJob and
 * retryJob are written by hand in submit.ts / review.ts, confirmedFields in internal.ts.
 * Audit lines carry ids, kind and counts only, never a field value.
 */

/** The job's fields in the contract's order, as the domain functions take them. */
export async function fieldsOf(em: Em, j: OcrJobEntity): Promise<ExtractedField[]> {
  const rows = await em.find(OcrFieldRow, { jobId: j.id as never });
  return OCR_FIELDS[j.kind as OcrDocumentKind].flatMap((spec) => {
    const r = rows.find((x) => x.key === spec.key);
    return r
      ? [
          {
            key: r.key,
            value: r.value ?? null,
            confidence: r.confidence,
            source: r.source as ExtractedField["source"],
            ...(r.issue ? { issue: r.issue as OcrFieldIssue } : {}),
          },
        ]
      : [];
  });
}

export async function wire(em: Em, j: OcrJobEntity): Promise<OcrJobWire> {
  const kind = j.kind as OcrDocumentKind;
  const fields = await fieldsOf(em, j);
  const review = reviewState(kind, fields);
  return {
    id: j.id as string,
    kind,
    status: j.status,
    failureReason: j.failureReason ?? null,
    fileId: j.fileId as string,
    fields: fields.map((f) => {
      const spec = OCR_FIELDS[kind].find((s) => s.key === f.key)!;
      return {
        key: f.key,
        type: spec.type,
        required: spec.required,
        value: f.value,
        confidence: f.confidence,
        band: confidenceBand(f.confidence),
        source: f.source,
        issue: f.issue ?? null,
      };
    }),
    attention: review.attention,
    canConfirm: j.status === "needs_review" && review.canConfirm,
    createdAt: j.createdAt.toISOString(),
    reviewDueAt: j.reviewDueAt?.toISOString() ?? null,
  };
}

/** The caller's own job, or not_found (another member's, another academy's, or none). */
export async function loadJob(em: Em, a: AuthData, id: string): Promise<OcrJobEntity> {
  try {
    fromPublicId("ocrJob", id);
  } catch {
    throw coded.invalidArgument("ocr_not_document_scan_id", "not a document scan id");
  }
  const j = await em.findOne(OcrJobRow, { id: id as never });
  if (!j || (j.submittedBy as string) !== a.userID)
    throw coded.notFound("ocr_document_scan_not_found", "document scan not found");
  return j;
}

/** A review past its window can't be confirmed or edited any more; it moves to `expired`. */
export function assertInReview(j: OcrJobEntity, now: Date): void {
  if (j.status !== "needs_review")
    throw coded.failedPrecondition(
      "ocr_failed_precondition",
      j.status === "queued" || j.status === "processing"
        ? "This document is still being read"
        : "This document scan is closed",
    );
  if (j.reviewDueAt && j.reviewDueAt < now) {
    j.status = "expired";
    j.finishedAt = now;
    j.updatedAt = now;
  }
}

// --- review ---------------------------------------------------------------------------------------

export async function getJobHandler(
  { a, em }: ActionContext,
  req: { id: string },
): Promise<OcrJobWire> {
  return wire(em, await loadJob(em, a, req.id));
}

/** Before the replay: a value over 200 characters is refused. */
export function prepareEditField(req: EditFieldRequest): void {
  if (req.value !== null && req.value.length > 200)
    throw coded.invalidArgument("ocr_value_is_too_long", "value is too long");
}

/** Records no audit line (never did): the answer is the response itself. */
export async function editFieldHandler(
  { a, em }: ActionContext,
  req: EditFieldRequest,
  _prepared: void,
): Promise<OcrJobWire> {
  const j = await loadJob(em, a, req.id);
  const kind = j.kind as OcrDocumentKind;
  if (!OCR_FIELDS[kind].some((s) => s.key === req.key))
    throw coded.invalidArgument(
      "ocr_unknown_field_for_this_document_kind",
      "unknown field for this document kind",
    );
  const now = new Date();
  assertInReview(j, now);
  if (j.status === "expired") return wire(em, j);
  const f = editedField(kind, req.key, req.value);
  const row = await em.findOne(OcrFieldRow, { jobId: j.id as never, key: req.key });
  if (row) {
    row.value = f.value;
    row.confidence = f.confidence;
    row.source = f.source;
    row.issue = f.issue ?? null;
  } else
    em.create(OcrFieldRow, {
      jobId: j.id as never,
      key: req.key,
      tenantId: j.tenantId,
      value: f.value,
      confidence: f.confidence,
      source: f.source,
      issue: f.issue ?? null,
    });
  j.updatedAt = now;
  await em.flush();
  return wire(em, j);
}

/** After the commit, so the expiry sticks: an expired review answers failed_precondition. */
export function finishEditField(out: OcrJobWire): OcrJobWire {
  if (out.status === "expired")
    throw coded.failedPrecondition(
      "ocr_this_review_window_has_closed_scan",
      "This review window has closed; scan it again",
    );
  return out;
}

export async function discardJobHandler(
  { a, em }: ActionContext,
  req: TransitionRequest,
): Promise<ActionResult<OcrJobWire>> {
  const j = await loadJob(em, a, req.id);
  if (j.status === "discarded") return { out: await wire(em, j), audit: null };
  const from = j.status as OcrJobStatus;
  if (!canTransitionOcrJob(from, "discarded"))
    throw coded.failedPrecondition(
      "ocr_this_document_scan_is_closed",
      "This document scan is closed",
    );
  const now = new Date();
  j.status = "discarded";
  j.finishedAt = now;
  j.updatedAt = now;
  // Discarded values serve no one: delete them now, not at the retention sweep.
  await em.nativeDelete(OcrFieldRow, { jobId: j.id as never });
  return {
    out: await wire(em, j),
    audit: {
      scopePath: j.rootPath,
      target: { type: "ocr_job", id: j.id as string },
      changes: [{ field: "status", before: from, after: "discarded", class: "public" }],
    },
  };
}
