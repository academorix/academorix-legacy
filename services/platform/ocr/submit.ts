// Academorix file contract:
// Purpose: submit, part of this unit.
// Boundary: what submit declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { OCR_DOCUMENT_KINDS, type OcrDocumentKind } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { files } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { OcrJobRow } from "./entities";
import { ocrJobQueued } from "./src/modules/ocr/events/ocr-events.event";
import { getOrm } from "./orm";
import {
  OCR_NOT_AVAILABLE,
  textractAllowed,
} from "./src/modules/ocr/services/ocr-providers.service";
import { wire } from "./src/modules/ocr/services/ocr-job-handlers.service";
import type { OcrJobWire } from "./wire";

/*
 * `POST /ocr/jobs`, written by hand (not generated), moved here unchanged from api.ts: the
 * residency gate (`textractAllowed`, async) answers before anything is read or stored, and the
 * cross-service `files.fileInfo` call runs inside the replay and outside any transaction, before
 * the job row is written; the queue event is published between the commit and the audit line.
 * See service.declaration.ts.
 */

/** The academy's root ltree label from any granted path. */
const rootPathOf = (paths: readonly string[]): string | null =>
  [...new Set(paths.map((p) => p.split(".")[0]!).filter(Boolean))].sort()[0] ?? null;

const isKind = (k: string): k is OcrDocumentKind =>
  (OCR_DOCUMENT_KINDS as readonly string[]).includes(k);

interface SubmitJobRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** A platform/files id (`fil_…`) the caller uploaded and the virus scan passed. */
  fileId: string;
  /** passport | national_id | visa | certificate | invoice | receipt */
  kind: string;
}

export const submitJob = api(
  { expose: true, auth: true, method: "POST", path: "/ocr/jobs" },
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
