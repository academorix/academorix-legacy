// Academorix file contract:
// Purpose: the tracking file of an analysed match (ADR 0080): its file slot `video_tracking` (a Parquet file owned by the match, in the private bucket in the region), the rules for copying it from a job's outputs, and the one short-lived read link the Doha CPU job's tracking work gets.
// Boundary: no caller reads it, its uploader included (sealed in `mayRead`, refused by `ownedFileUrl`); only video-analysis asks, with the tenant, the match and the file from its own rows; never a URL to anyone else.
// Runtime: encore service (files)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../service-kit/errors";
import { careFiles } from "../services/bucket.service";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { inputUrlTtl } from "../functions/video-job-ttl.function";
import { trackingOwnerOk, VIDEO_TRACKING_PURPOSE } from "./video-tracking-rules";

export {
  isParquet,
  TRACKING_MAX_BYTES,
  TRACKING_MIME,
  TRACKING_OUTPUT_NAME,
  trackingOwnerOk,
  VIDEO_TRACKING_PURPOSE,
} from "./video-tracking-rules";

/*
 * Every track's position per analysed frame, one Parquet file per match: written by the match's
 * analysis job beside its result (`tracking.parquet` among the job's outputs), copied here into the
 * match's `video_tracking` slot by video-analysis as the person who started the job
 * (`storeVideoJobOutput`), rewritten without the tracks no one may keep (approval, a consent
 * withdrawal), and removed with the raw video (30 days), the match and the academy. Positions only:
 * the worker refuses any other column (`workers/vision/video-analysis/src/worker/tracking/store.py`).
 *
 * The slot is strict-removal (a withdrawal's rewrite must leave no old copy behind) and sealed: the
 * generic download never signs it and `ownedFileUrl` refuses it; the only reader is the Doha CPU job,
 * through `videoJobTrackingInputUrl` (15 minutes).
 */

/**
 * The tracking job's one input: a short signed GET of the match's clean tracking file (never of a
 * video: the slot is `video_tracking`, the owner a match). Not found when the file is gone (the raw
 * video's 30 days ended, a rewrite replaced it, the match was deleted). Internal only; the caller is
 * video-analysis' signed worker protocol, which names the tenant, match and file from its own rows.
 */
export const videoJobTrackingInputUrl = api(
  {
    expose: false,
    sensitive: true,
    method: "POST",
    path: "/internal/files/video-jobs/tracking-input",
  },
  async (req: {
    tenantId: string;
    ownerId: string;
    fileId: string;
    ttlSeconds?: number;
  }): Promise<{
    parts: { partNumber: number; url: string; sizeBytes: number }[];
    expiresAt: string;
  }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("file", req.fileId);
      const missing = () =>
        coded.notFound("files_tracking_file_not_found", "the tracking file is not stored");
      if (!trackingOwnerOk(req.ownerId)) throw missing();
      const f = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.findOne(FileRow, {
          id: req.fileId,
          ownerId: req.ownerId,
          purpose: VIDEO_TRACKING_PURPOSE,
          status: "clean",
        }),
      );
      if (!f || f.hiddenAt) throw missing();
      const ttl = inputUrlTtl(req.ttlSeconds);
      const url = (await careFiles.signedDownloadUrl(f.objectKey, { ttl })).url;
      return {
        parts: [{ partNumber: 1, url, sizeBytes: f.sizeBytes }],
        expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      };
    }),
);
