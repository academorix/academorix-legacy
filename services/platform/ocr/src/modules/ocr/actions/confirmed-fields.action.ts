// Academorix file contract:
// Purpose: Internal POST /internal/ocr/jobs/confirmed endpoint that hands a confirmed job's field values to the owning service, never a draft.
// Boundary: what confirmed-fields.action declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { OcrJobRow } from "../../../../entities";
import { getOrm } from "../../../../orm";
import { fieldsOf } from "../services/ocr-job-handlers.service";
import type { ConfirmedOcrJob } from "../../../../wire";

/*
 * `POST /internal/ocr/jobs/confirmed`, written by hand (not generated), moved here unchanged from
 * api.ts: it carries `expose: false` and a tag, which the generator does not write. The owning
 * services read a confirmed job's full values here; nothing is audited or logged.
 */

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
