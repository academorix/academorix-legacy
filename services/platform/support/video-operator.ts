// Academorix file contract:
// Purpose: serves the Ops app's video runs view: runs per academy, how they ended and the GPU time they held.
// Boundary: operators only (the owning service re-checks the roster flag and the second factor); counts, words and stable codes, never a person, a video or an error text.
// Runtime: encore service (support)
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { api } from "encore.dev/api";
import { video_analysis } from "~encore/clients";

import { guard } from "../../lib/errors";
import type { VideoOperatorRunsWire } from "../../coaching/video-analysis/operator-runs-wire";
import { operatorFor } from "./operator-console";

/*
 * The operator app's video analysis view (lead's queue, step 2; Ops board OpsVideoRuns). Served
 * here because a tenant-data service answers an operator `not_found` outside a support session
 * (impersonationGuard, spec 046 criterion 3.5), like `GET /support/operator/ai/spend`.
 *
 *   GET /support/operator/video/runs   runs, failures by code and GPU seconds per academy (video-analysis)
 */

export const operatorVideoRuns = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/video/runs" },
  async (req: { days?: number }): Promise<VideoOperatorRunsWire> =>
    guard(async () => {
      await operatorFor(false);
      return video_analysis.videoOperatorRuns(req.days !== undefined ? { days: req.days } : {});
    }),
);
