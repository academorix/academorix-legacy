// Academorix file contract:
// Purpose: serves the Ops app's video runs view and the operator's sample-result purge.
// Boundary: operators only (the owning service re-checks the roster flag and the second factor); counts, words, stable codes and academy ids, never a person, a video or an error text.
// Runtime: encore service (support)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md; CTO ruling 27 Nov 2026 (G-15 follow-up)

import { tryFromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { video_analysis } from "~encore/clients";

import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { VideoOperatorRunsWire } from "../../../../../../vision/video-analysis/src/modules/match_analysis/functions/operator-runs-wire.function";
import type { VideoSamplePurgeWire } from "../../../../../../vision/video-analysis/src/modules/sample_purge/functions/sample-purge-wire.function";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { operatorFor } from "./operator-console.action";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";

/*
 * The operator app's video analysis view (lead's queue, step 2; Ops board OpsVideoRuns). Served
 * here because a tenant-data service answers an operator `not_found` outside a support session
 * (impersonationGuard, spec 046 criterion 3.5), like `GET /support/operator/ai/spend`.
 *
 *   GET  /support/operator/video/runs           runs, failures by code and GPU seconds per academy (video-analysis)
 *   POST /support/operator/video/sample-purge   remove what sample (demo-engine) results left in
 *                                               development and Coach Studio (video-analysis
 *                                               `purgeSampleResults`)
 *
 * The purge (CTO ruling 27 Nov 2026): the roster's `support` capability and a fresh second factor
 * first, then a reason (the operator trail keeps it, before anything runs). Development and staging
 * delete; production only reports counts unless `ownerConfirmedProduction` is set — video-analysis
 * decides that from its own environment, never from this request. `reportOnly` counts anywhere.
 */

export const operatorVideoRuns = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/video/runs",
  },
  async (req: { days?: number }): Promise<VideoOperatorRunsWire> =>
    guard(async () => {
      await operatorFor(false);
      return video_analysis.videoOperatorRuns(req.days !== undefined ? { days: req.days } : {});
    }),
);

interface SamplePurgeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** One academy (`ten_…`); absent = every academy. */
  tenantId?: string | null;
  /** Only count, whatever the environment. */
  reportOnly?: boolean | null;
  /** Production only: the owner confirmed the delete (otherwise production reports). */
  ownerConfirmedProduction?: boolean | null;
  reason: string;
}

export const operatorVideoSamplePurge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/video/sample-purge",
  },
  async (req: SamplePurgeRequest): Promise<VideoSamplePurgeWire> =>
    guard(async () => {
      const a = await operatorWith("support", { stepUp: true });
      const reason = await operatorReason(req.reason);
      if (req.tenantId && !tryFromPublicId("tenant", req.tenantId))
        throw coded.notFound("support_academy_not_found", "academy not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: "videoSamplePurge",
          key: req.idempotencyKey,
        },
        async () => {
          await logOperatorAction(
            a,
            req.tenantId ?? null,
            "video.sample_purge_requested",
            `Remove sample video results${req.reportOnly === true ? " (report only)" : ""}: ${reason}`,
          );
          return video_analysis.purgeSampleResults({
            tenantId: req.tenantId ?? null,
            reportOnly: req.reportOnly === true,
            ownerConfirmedProduction: req.ownerConfirmedProduction === true,
            reason,
          });
        },
      );
    }),
);
