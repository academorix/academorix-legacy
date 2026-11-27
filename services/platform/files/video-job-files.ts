import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard, coded } from "../../lib/errors";
import { careFiles, errorClass, isObjectNotFound } from "./bucket";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { FAKE_PART_BYTES, MATCH_VIDEO_PURPOSE } from "./video-storage";

/*
 * Presigned URLs for one AWS Batch video job (ADR 0045). The GPU worker runs outside the UAE when
 * the GPU region is not me-central-1, and never holds bucket credentials: video-analysis asks here,
 * with the tenant and ids from its own job rows (never from the worker or a client), for
 *
 *   - short-lived GET URLs of the match video's stored parts (`videoJobInputUrls`, 1 hour), and
 *   - short-lived PUT URLs for the job's outputs (`videoJobOutputUrls`, 15 minutes), under
 *     `<tenant uuid>/video-jobs/<job uuid>/<name>` in the same private `care-files` bucket.
 *
 * Objects stay in the app's bucket (the UAE); the worker streams and keeps nothing. The result is
 * read back (`readVideoJobResult`, at most 10 MB, JSON only). The job's whole prefix is removed
 * (`removeVideoJobOutputs`) whenever the job settles, succeeded, failed, timed out or cancelled,
 * again by video-analysis' sweep once the job's last PUT URL has expired, before its match is
 * deleted, and with the academy (erasure.ts deletes `<tenant uuid>/video-jobs/`). These objects
 * have no `files` row, so nothing else would ever delete them. Internal only, no caller: same shape
 * as `purgeMatchVideo`.
 */

export const INPUT_URL_TTL_S = 60 * 60;
export const OUTPUT_URL_TTL_S = 15 * 60;
const MAX_RESULT_BYTES = 10 * 1024 * 1024;
/**
 * Output names a job may write: the result only. Clips (video of children) are refused until the
 * clips lane brings their own retention and consent-withdrawal deletion.
 */
const OUTPUT_NAME = /^result\.json$/;

/** Every job output of one academy lives under this prefix (tenant erasure removes it whole). */
export const videoJobsPrefix = (tenantId: string) =>
  `${fromPublicId("tenant", tenantId)}/video-jobs/`;
const jobPrefix = (tenantId: string, jobId: string) =>
  `${videoJobsPrefix(tenantId)}${fromPublicId("videoJob", jobId)}`;

/**
 * The two bucket calls a prefix pass needs. Encore's parser only accepts a bucket used through its
 * own methods, so a bucket is never passed as a value: callers hand in these thin wrappers.
 */
export interface PrefixBucket {
  remove(key: string): Promise<void>;
  list(query: { prefix: string }): AsyncGenerator<{ name: string }>;
}
export const careFilesOps: PrefixBucket = {
  remove: (key) => careFiles.remove(key),
  list: (query) => careFiles.list(query),
};

/**
 * Remove every object under a prefix (a listing of our own keyed prefix; idempotent). An object
 * already gone counts as removed. Any other failure is reported, never swallowed: every entry is
 * still tried, then this throws with the failure count and the error class names only, so the
 * caller keeps its record and retries (erasure's redelivery, the video sweep). Returns the
 * number of entries removed.
 */
export async function removePrefix(
  prefix: string,
  bucket: PrefixBucket = careFilesOps,
  /** Entries to leave in place (tenant erasure keeps the certificate of erasure). */
  keep: (name: string) => boolean = () => false,
): Promise<number> {
  let removed = 0;
  const failed: string[] = [];
  for await (const entry of bucket.list({ prefix })) {
    if (keep(entry.name)) continue;
    try {
      await bucket.remove(entry.name);
      removed++;
    } catch (e) {
      if (isObjectNotFound(e)) removed++;
      else failed.push(errorClass(e));
    }
  }
  if (failed.length)
    throw new Error(
      `files: ${failed.length} object removals failed under a prefix (${[...new Set(failed)].join(", ")})`,
    );
  return removed;
}

export interface VideoJobPartUrl {
  partNumber: number;
  url: string;
  sizeBytes: number;
}

export const videoJobInputUrls = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/input" },
  async (req: {
    tenantId: string;
    ownerId: string;
    fileId: string;
  }): Promise<{ parts: VideoJobPartUrl[]; expiresAt: string }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("videoMatch", req.ownerId);
      fromPublicId("file", req.fileId);
      const f = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: MATCH_VIDEO_PURPOSE,
          status: "stored",
        }),
      );
      if (!f) throw coded.notFound("files_video_not_found", "video not found");
      const sign = async (key: string) =>
        (await careFiles.signedDownloadUrl(key, { ttl: INPUT_URL_TTL_S })).url;
      const parts: VideoJobPartUrl[] = [];
      if (await careFiles.exists(f.objectKey)) {
        // One object (a completed S3 multipart upload).
        parts.push({ partNumber: 1, url: await sign(f.objectKey), sizeBytes: f.sizeBytes });
      } else {
        // The part layout of the local storage (`<object key>/p/<n>`, video-storage.ts).
        const n = Math.ceil(f.sizeBytes / FAKE_PART_BYTES);
        for (let i = 1; i <= n; i++)
          parts.push({
            partNumber: i,
            url: await sign(`${f.objectKey}/p/${i}`),
            sizeBytes: i < n ? FAKE_PART_BYTES : f.sizeBytes - FAKE_PART_BYTES * (n - 1),
          });
      }
      return { parts, expiresAt: new Date(Date.now() + INPUT_URL_TTL_S * 1000).toISOString() };
    }),
);

export const videoJobOutputUrls = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/outputs" },
  async (req: {
    tenantId: string;
    jobId: string;
    names: string[];
  }): Promise<{ urls: { name: string; url: string }[]; expiresAt: string }> =>
    guard(async () => {
      const prefix = jobPrefix(req.tenantId, req.jobId);
      const names = [...new Set(req.names)];
      if (!names.length || names.length > 20 || !names.every((n) => OUTPUT_NAME.test(n)))
        throw coded.invalidArgument("files_unknown_output_name", "unknown output name");
      const urls = [];
      for (const name of names)
        urls.push({
          name,
          url: (await careFiles.signedUploadUrl(`${prefix}/${name}`, { ttl: OUTPUT_URL_TTL_S }))
            .url,
        });
      return { urls, expiresAt: new Date(Date.now() + OUTPUT_URL_TTL_S * 1000).toISOString() };
    }),
);

export const readVideoJobResult = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/result" },
  async (req: {
    tenantId: string;
    jobId: string;
  }): Promise<{ result: Record<string, unknown> | null }> =>
    guard(async () => {
      const key = `${jobPrefix(req.tenantId, req.jobId)}/result.json`;
      if (!(await careFiles.exists(key))) return { result: null };
      if ((await careFiles.attrs(key)).size > MAX_RESULT_BYTES)
        throw coded.invalidArgument("files_result_too_large", "result too large");
      try {
        const parsed = JSON.parse((await careFiles.download(key)).toString("utf8")) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error("not an object");
        return { result: parsed as Record<string, unknown> };
      } catch {
        throw coded.invalidArgument("files_result_is_not_json", "result is not JSON");
      }
    }),
);

/** Remove everything one job wrote (result and any other output). Idempotent. */
export const removeVideoJobOutputs = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/outputs/remove" },
  async (req: { tenantId: string; jobId: string }): Promise<{ removed: number }> =>
    guard(async () => ({ removed: await removePrefix(`${jobPrefix(req.tenantId, req.jobId)}/`) })),
);
