// Academorix file contract:
// Purpose: Hand-written confirmJob and retryJob endpoints, each publishing its event between the commit and the audit line.
// Boundary: what review-job.action declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  reviewState,
  canTransitionOcrJob,
  type OcrDocumentKind,
  type OcrJobStatus,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { recordAudit } from "../../../../audit-publish";
import { idempotencyStore } from "../../../../cache";
import { ocrExtractionConfirmed, ocrJobQueued } from "../events/ocr-events.event";
import { getOrm } from "../../../../orm";
import { assertInReview, fieldsOf, loadJob, wire } from "../services/ocr-job-handlers.service";
import type { OcrJobWire, TransitionRequest } from "../../../../wire";

/*
 * `PUT /ocr/jobs/:id/confirm` and `PUT /ocr/jobs/:id/retry`, written by hand (not generated),
 * moved here unchanged from api.ts: both publish an event between the commit and the audit line,
 * with the same `now` the row got (taken before the ORM is opened). See service.declaration.ts.
 */

export const confirmJob = api(
  { expose: true, auth: true, method: "PUT", path: "/ocr/jobs/:id/confirm" },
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

export const retryJob = api(
  { expose: true, auth: true, method: "PUT", path: "/ocr/jobs/:id/retry" },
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
