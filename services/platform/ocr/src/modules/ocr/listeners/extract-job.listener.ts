// Academorix file contract:
// Purpose: Subscribes to ocr-job-queued, reads the file bytes through platform/files, runs the engine adapter and the shared processExtraction check, and stores the fields or the failure reason on the job.
// Boundary: what extract-job.listener declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import {
  canTransitionOcrJob,
  OCR_REVIEW_WINDOW_DAYS,
  processExtraction,
  type DocumentExtractionProvider,
  type ExtractedField,
  type OcrDocumentKind,
  type OcrJobStatus,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import { OcrFieldRow, OcrJobRow } from "../../../database/entities/entities";
import { ocrJobQueued, type OcrJobQueuedV1 } from "../events/ocr-events.event";
import { getOrm } from "../../../database/orm";
import { ocrNotConfigured, ocrProvider } from "../services/ocr-providers.service";

/*
 * The extraction (ADR 0024 decision 6): claim the queued job, read the file's bytes through
 * platform/files (never stored here), run the engine adapter, run the contract's checks
 * (`processExtraction`: MRZ cross-check, totals, formats) and park the fields for review. Every
 * failure ends the job `failed` with a reason the review sheet can show; nothing is thrown, so a
 * poisoned message isn't retried forever.
 */

/** A claim older than this is taken to be a crashed run and is taken over by a redelivery. */
const STALE_CLAIM_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

export type OcrFailureReason = "not_configured" | "file_unavailable" | "engine_error";

export async function runExtraction(
  msg: OcrJobQueuedV1,
  /** Tests pass a fake (or null); left out, the gated engine from `ocrProvider()`. */
  providerArg?: DocumentExtractionProvider | null,
  now: Date = new Date(),
): Promise<void> {
  const provider = providerArg === undefined ? await ocrProvider() : providerArg;
  const orm = await getOrm();
  const t = { tenantID: msg.tenantId };

  const job = await withTenant(orm, t, async (em) => {
    const j = await em.findOne(OcrJobRow, { id: msg.jobId as never });
    if (!j) return null;
    const stale =
      j.status === "processing" && now.getTime() - j.updatedAt.getTime() > STALE_CLAIM_MS;
    if (j.status !== "queued" && !stale) return null; // a redelivery, or discarded meanwhile
    j.status = "processing";
    j.updatedAt = now;
    return {
      kind: j.kind as OcrDocumentKind,
      fileId: j.fileId as string,
      submittedBy: j.submittedBy as string,
    };
  });
  if (!job) return;

  const fail = (reason: OcrFailureReason) =>
    withTenant(orm, t, async (em) => {
      const j = await em.findOne(OcrJobRow, { id: msg.jobId as never });
      if (!j || !canTransitionOcrJob(j.status as OcrJobStatus, "failed")) return;
      j.status = "failed";
      j.failureReason = reason;
      j.updatedAt = now;
    });

  if (!provider || !provider.supports(job.kind)) {
    if (!provider) warn(await ocrNotConfigured(), { jobId: msg.jobId });
    return fail("not_configured");
  }

  let content: { mime: string; base64: string };
  try {
    content = await files.fileContent(
      { fileId: job.fileId, uploadedBy: job.submittedBy },
      { authData: authAs({ tenantID: msg.tenantId, name: "Document scan" }) },
    );
  } catch {
    return fail("file_unavailable");
  }

  let fields: ExtractedField[];
  try {
    const raw = await provider.extract({
      kind: job.kind,
      bytes: Buffer.from(content.base64, "base64"),
      contentType: content.mime,
    });
    fields = processExtraction(job.kind, raw, now);
  } catch (e) {
    // The engine's message, never the document's content.
    warn("ocr: extraction failed", { jobId: msg.jobId, error: String(e).slice(0, 200) });
    return fail("engine_error");
  }

  await withTenant(orm, t, async (em) => {
    const j = await em.findOne(OcrJobRow, { id: msg.jobId as never });
    if (!j || !canTransitionOcrJob(j.status as OcrJobStatus, "needs_review")) return;
    await em.nativeDelete(OcrFieldRow, { jobId: j.id as never });
    for (const f of fields)
      em.create(OcrFieldRow, {
        jobId: j.id as never,
        key: f.key,
        tenantId: j.tenantId,
        value: f.value,
        confidence: f.confidence,
        source: f.source,
        issue: f.issue ?? null,
      });
    j.status = "needs_review";
    j.provider = provider.key;
    j.failureReason = null;
    j.reviewDueAt = new Date(now.getTime() + OCR_REVIEW_WINDOW_DAYS * DAY_MS);
    j.updatedAt = now;
  });
}

export const _extract = new Subscription(ocrJobQueued, "ocr-extract", {
  handler: (m) => runExtraction(m),
});
