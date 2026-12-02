import {
  canTransitionOcrJob,
  confidenceBand,
  editField as editedField,
  OCR_DOCUMENT_KINDS,
  OCR_FIELDS,
  reviewState,
  type ExtractedField,
  type OcrDocumentKind,
  type OcrFieldIssue,
  type OcrJobStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { files } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { OcrFieldRow, OcrJobRow, type OcrJobEntity } from "../../../database/entities/entities";
import { OCR_NOT_AVAILABLE, textractAllowed } from "../services/ocr-providers.service";
import { ocrExtractionConfirmed, ocrJobQueued } from "../events/ocr-events.event";
import { getOrm } from "../../../database/orm";
import type { ActionContext } from "#lib/kit/action";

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
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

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

/** The academy's root ltree label from any granted path. */
const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

const isKind = (k: string): k is OcrDocumentKind =>
  (OCR_DOCUMENT_KINDS as readonly string[]).includes(k);

/** The job's fields in the contract's order, as the domain functions take them. */
async function fieldsOf(em: Em, j: OcrJobEntity): Promise<ExtractedField[]> {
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

async function wire(em: Em, j: OcrJobEntity): Promise<OcrJobWire> {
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
async function loadJob(em: Em, a: AuthData, id: string): Promise<OcrJobEntity> {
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
function assertInReview(j: OcrJobEntity, now: Date): void {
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

// --- submit ---------------------------------------------------------------------------------------

interface SubmitJobRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A platform/files id (`fil_…`) the caller uploaded and the virus scan passed. */
  fileId: string;
  /** passport | national_id | visa | certificate | invoice | receipt */
  kind: string;
}

export const submitJob = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/ocr/jobs" },
  async (req: SubmitJobRequest): Promise<OcrJobWire> =>
    guard(async () => {
      const a = tenantCaller();
      // Before anything is read or stored: the engine is outside the UAE (providers.ts).
      if (!(await textractAllowed()))
        throw coded.failedPrecondition("ocr_not_available", OCR_NOT_AVAILABLE);
      if (!isKind(req.kind))
        throw coded.invalidArgument("ocr_unknown_document_kind", "unknown document kind");
      try {
        fromPublicId("file", req.fileId);
      } catch {
        throw coded.invalidArgument("ocr_not_file_id", "not a file id");
      }
      const rootPath = rootPathOf(a.grantedPaths);
      if (!rootPath)
        throw coded.failedPrecondition(
          "ocr_academy_has_no_root_scope",
          "the academy has no root scope",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `submitJob:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          // idem-sweep: checked. The file is the caller's own upload (uploadedBy never changes);
          // the not-found hides anyone else's.
          const { files: found } = await files.fileInfo({ fileIds: [req.fileId] });
          const f = found[0];
          // Only the caller's own upload; anyone else's reads as missing.
          if (!f || f.uploadedBy !== a.userID)
            throw coded.notFound("ocr_file_not_found", "file not found");
          if (f.status !== "clean")
            throw coded.failedPrecondition(
              "ocr_failed_precondition",
              f.status === "scanning" || f.status === "pending"
                ? "This file is still being checked"
                : "This file failed the virus scan",
            );
          const now = new Date();
          const out = await withTenant(await getOrm(), a, async (em) => {
            const j = em.create(OcrJobRow, {
              id: newPublicId("ocrJob") as never,
              tenantId: a.tenantID as never,
              kind: req.kind,
              fileId: req.fileId as never,
              submittedBy: a.userID as never,
              rootPath,
              status: "queued",
              failureReason: null,
              provider: null,
              createdAt: now,
              updatedAt: now,
              reviewDueAt: null,
              finishedAt: null,
            });
            await em.flush();
            return wire(em, j);
          });
          await ocrJobQueued.publish({
            version: 1,
            tenantId: a.tenantID,
            jobId: out.id,
            occurredAt: now.toISOString(),
          });
          await recordAudit(a, a.tenantID, {
            action: "ocr_job.submitted",
            scopePath: rootPath,
            target: { type: "ocr_job", id: out.id },
            changes: [{ field: "kind", after: req.kind, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- review ---------------------------------------------------------------------------------------

/** The body of `getJob`: the generated wrapper does the session, the permission, the transaction. */
export async function getJobHandler(
  { a, em }: ActionContext,
  req: { id: string },
): Promise<OcrJobWire> {
  const { id } = req;
  return wire(em, await loadJob(em, a, id));
}

interface EditFieldRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  key: string;
  /** The corrected value in the contract's format; null clears it. */
  value: string | null;
}

export const editField = api(
  { expose: true, sensitive: true, auth: true, method: "PATCH", path: "/ocr/jobs/:id/fields/:key" },
  async (req: EditFieldRequest): Promise<OcrJobWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.value !== null && req.value.length > 200)
        throw coded.invalidArgument("ocr_value_is_too_long", "value is too long");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `editField:${req.id}:${req.key}`,
          key: req.idempotencyKey,
        },
        async () => {
          const out = await withTenant(await getOrm(), a, async (em) => {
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
          });
          // Thrown after the commit so the expiry sticks.
          if (out.status === "expired")
            throw coded.failedPrecondition(
              "ocr_this_review_window_has_closed_scan",
              "This review window has closed; scan it again",
            );
          return out;
        },
      );
    }),
);

interface TransitionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

export const confirmJob = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/ocr/jobs/:id/confirm" },
  async (req: TransitionRequest): Promise<OcrJobWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `confirmJob:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const r = await withTenant(await getOrm(), a, async (em) => {
            const j = await loadJob(em, a, req.id);
            if (j.status === "confirmed") return { out: await wire(em, j), changed: null };
            assertInReview(j, now);
            if (j.status === "expired") return { out: await wire(em, j), changed: null };
            const fields = await fieldsOf(em, j);
            const review = reviewState(j.kind as OcrDocumentKind, fields);
            if (!review.canConfirm)
              throw coded.failedPrecondition(
                "ocr_check_highlighted_fields_first",
                "Check the highlighted fields first",
              );
            j.status = "confirmed";
            j.finishedAt = now;
            j.updatedAt = now;
            const edited = fields.filter((f) => f.source === "user").length;
            return {
              out: await wire(em, j),
              changed: { rootPath: j.rootPath, kind: j.kind, count: fields.length, edited },
            };
          });
          if (r.changed) {
            await ocrExtractionConfirmed.publish({
              version: 1,
              tenantId: a.tenantID,
              jobId: r.out.id,
              kind: r.changed.kind,
              correlationId: req.idempotencyKey,
              occurredAt: now.toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "ocr_job.confirmed",
              scopePath: r.changed.rootPath,
              target: { type: "ocr_job", id: r.out.id },
              changes: [
                { field: "status", before: "needs_review", after: "confirmed", class: "public" },
                { field: "field_count", after: r.changed.count, class: "public" },
                { field: "edited_count", after: r.changed.edited, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          }
          if (r.out.status === "expired")
            throw coded.failedPrecondition(
              "ocr_this_review_window_has_closed_scan",
              "This review window has closed; scan it again",
            );
          return r.out;
        },
      );
    }),
);

export const discardJob = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/ocr/jobs/:id/discard" },
  async (req: TransitionRequest): Promise<OcrJobWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `discardJob:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await withTenant(await getOrm(), a, async (em) => {
            const j = await loadJob(em, a, req.id);
            if (j.status === "discarded") return { out: await wire(em, j), from: null };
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
            return { out: await wire(em, j), from: { status: from, rootPath: j.rootPath } };
          });
          if (r.from)
            await recordAudit(a, a.tenantID, {
              action: "ocr_job.discarded",
              scopePath: r.from.rootPath,
              target: { type: "ocr_job", id: r.out.id },
              changes: [
                { field: "status", before: r.from.status, after: "discarded", class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return r.out;
        },
      );
    }),
);

export const retryJob = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/ocr/jobs/:id/retry" },
  async (req: TransitionRequest): Promise<OcrJobWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `retryJob:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const r = await withTenant(await getOrm(), a, async (em) => {
            const j = await loadJob(em, a, req.id);
            // Already back in the queue (a second call): a no-op.
            if (j.status === "queued" || j.status === "processing")
              return { out: await wire(em, j), rootPath: null };
            if (!canTransitionOcrJob(j.status as OcrJobStatus, "queued"))
              throw coded.failedPrecondition(
                "ocr_only_scan_that_could",
                "Only a scan that couldn't be read can be retried",
              );
            j.status = "queued";
            j.failureReason = null;
            j.updatedAt = now;
            return { out: await wire(em, j), rootPath: j.rootPath };
          });
          if (r.rootPath) {
            await ocrJobQueued.publish({
              version: 1,
              tenantId: a.tenantID,
              jobId: r.out.id,
              occurredAt: now.toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "ocr_job.retried",
              scopePath: r.rootPath,
              target: { type: "ocr_job", id: r.out.id },
              changes: [{ field: "status", before: "failed", after: "queued", class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return r.out;
        },
      );
    }),
);

// --- internal (owning services) -------------------------------------------------------------------

export interface ConfirmedOcrJob {
  jobId: string;
  kind: string;
  fileId: string;
  submittedBy: string;
  /** Full values, sensitive ones included: the owner writes its record and masks on its reads. */
  fields: { key: string; value: string | null; source: string }[];
}

/**
 * A confirmed job's values for the service that owns the record (finance receipts, documents,
 * staff credentials, athlete identity), in the caller's academy. Anything else is not_found or
 * failed_precondition; never a draft under review.
 */
export const confirmedFields = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/ocr/jobs/confirmed",
    tags: ["writes-as-caller"],
  },
  async (req: { jobId: string }): Promise<ConfirmedOcrJob> =>
    guard(async () => {
      const a = tenantCaller();
      try {
        fromPublicId("ocrJob", req.jobId);
      } catch {
        throw coded.invalidArgument("ocr_not_document_scan_id", "not a document scan id");
      }
      return withTenant(await getOrm(), a, async (em) => {
        const j = await em.findOne(OcrJobRow, { id: req.jobId as never });
        if (!j) throw coded.notFound("ocr_document_scan_not_found", "document scan not found");
        if (j.status !== "confirmed")
          throw coded.failedPrecondition(
            "ocr_this_document_scan_is_not_confirmed",
            "This document scan isn't confirmed",
          );
        const fields = await fieldsOf(em, j);
        return {
          jobId: j.id as string,
          kind: j.kind,
          fileId: j.fileId as string,
          submittedBy: j.submittedBy as string,
          fields: fields.map((f) => ({ key: f.key, value: f.value, source: f.source })),
        };
      });
    }),
);
