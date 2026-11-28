import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard, coded } from "../../lib/errors";
import { careFiles, errorClass, isObjectNotFound } from "./bucket";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import { inputUrlTtl } from "./video-job-ttl";
import { MATCH_VIDEO_PURPOSE, videoStorage } from "./video-storage";

/*
 * Presigned URLs for one remote video job: the Cloud Run jobs (ADR 0073: the CPU job in Doha, or
 * with the owner's assessments the GPU job in the EU) and the superseded AWS Batch seam (ADR 0045,
 * history). The worker never holds bucket credentials: video-analysis asks here,
 * with the tenant and ids from its own job rows (never from the worker or a client), for
 *
 *   - short-lived GET URLs of the match video (`videoJobInputUrls`, 1 hour: the stored parts of the
 *     local fake, or one presigned GET of the real bucket's object; the storage seam makes them; the
 *     EU GPU job asks for 15 minutes, ADR 0073 addendum, and never gets longer than the hour), and
 *   - short-lived PUT URLs for the job's outputs (`videoJobOutputUrls`, 15 minutes), under
 *     `<tenant uuid>/video-jobs/<job uuid>/<name>` in the same private `care-files` bucket.
 *
 * Objects stay in the app's bucket; the worker streams and keeps nothing. The result is read back
 * (`readVideoJobResult`, at most 10 MB, JSON only). A job that cuts clips (a highlight cut or a
 * trial day's clips on the Doha CPU job, ADR 0073 decision 13) may also write `<clip id>.mp4`
 * files, each only for an id its own stored spec names (video-analysis checks that before asking
 * here); the owner service copies each into its slot (api.ts `storeVideoJobOutput`: highlight_clip,
 * highlight_reel, trial_clip, with their retention and consent-withdrawal deletion) as the person
 * who started the job. The job's whole prefix is removed
 * (`removeVideoJobOutputs`) whenever the job settles, succeeded, failed, timed out or cancelled,
 * again by video-analysis' sweep once the job's last PUT URL has expired, before its match is
 * deleted, and with the academy (erasure.ts deletes `<tenant uuid>/video-jobs/`). These objects
 * have no `files` row, so nothing else would ever delete them. Internal only, no caller: same shape
 * as `purgeMatchVideo`.
 */

export { INPUT_URL_TTL_S } from "./video-job-ttl";
export const OUTPUT_URL_TTL_S = 15 * 60;
const MAX_RESULT_BYTES = 10 * 1024 * 1024;
/** Output names a job may write: the result (every job). */
const OUTPUT_NAME = /^result\.json$/;
/**
 * A clip job's outputs: the result, and a blurred MP4 per clip or reel named by its public id.
 * They live in the job's prefix only until the job settles; the slot copy carries the retention
 * and the consent-withdrawal deletion (`storeVideoJobOutput`).
 */
const CLIP_OUTPUT_NAME = /^(result\.json|[a-z]{2,5}_[0-9A-Za-z]{8,40}\.mp4)$/;
/** One clip or reel file a clip job wrote (`<public id>.mp4`); copied into its slot by api.ts. */
export const CLIP_OUTPUT_FILE = /^[a-z]{2,5}_[0-9A-Za-z]{8,40}\.mp4$/;
const MAX_OUTPUTS = 20;
/** A clip job names a file per clip and per reel: at most 40 reels of up to 9 clips each. */
const MAX_CLIP_OUTPUTS = 400;

/** Where the owner of a job's input file is, and the slot's purpose: a match, trial or skills. */
function inputOwner(ownerId: string): string {
  if (typeof ownerId === "string" && ownerId.startsWith("vts_")) {
    fromPublicId("videoTrialSession", ownerId);
    return MATCH_VIDEO_PURPOSE;
  }
  if (typeof ownerId === "string" && ownerId.startsWith("ska_")) {
    fromPublicId("skillAttempt", ownerId);
    return SKILL_CLIP_PURPOSE;
  }
  fromPublicId("videoMatch", ownerId);
  return MATCH_VIDEO_PURPOSE;
}

/** Every job output of one academy lives under this prefix (tenant erasure removes it whole). */
export const videoJobsPrefix = (tenantId: string) =>
  `${fromPublicId("tenant", tenantId)}/video-jobs/`;
export const jobPrefix = (tenantId: string, jobId: string) =>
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
  { expose: false, sensitive: true, method: "POST", path: "/internal/files/video-jobs/input" },
  async (req: {
    tenantId: string;
    ownerId: string;
    fileId: string;
    /** Seconds the URLs live: shorter than the hour only (60 to 3,600); the hour when unset. */
    ttlSeconds?: number;
  }): Promise<{ parts: VideoJobPartUrl[]; expiresAt: string }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      // A match video (a match, a highlight cut), a trial session's video or a skills clip.
      const purpose = inputOwner(req.ownerId);
      fromPublicId("file", req.fileId);
      const f = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose,
          status: "stored",
        }),
      );
      if (!f) throw coded.notFound("files_video_not_found", "video not found");
      // The storage knows its layout: the local fake's parts (`<object key>/p/<n>`) as signed
      // `care-files` URLs, or the real bucket's one object as one presigned GET (video-storage.ts).
      const ttl = inputUrlTtl(req.ttlSeconds);
      const storage = await videoStorage();
      const parts: VideoJobPartUrl[] = await storage.readUrls(
        f.objectKey,
        f.sizeBytes,
        storage.partSizeFor(f.sizeBytes),
        ttl,
      );
      return { parts, expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
    }),
);

export const videoJobOutputUrls = api(
  { expose: false, sensitive: true, method: "POST", path: "/internal/files/video-jobs/outputs" },
  async (req: {
    tenantId: string;
    jobId: string;
    names: string[];
    /** A job that cuts clips (video-analysis decides it from the job's own kind). */
    clips?: boolean;
  }): Promise<{ urls: { name: string; url: string }[]; expiresAt: string }> =>
    guard(async () => {
      const prefix = jobPrefix(req.tenantId, req.jobId);
      const names = [...new Set(req.names)];
      const [pattern, max] = req.clips
        ? [CLIP_OUTPUT_NAME, MAX_CLIP_OUTPUTS]
        : [OUTPUT_NAME, MAX_OUTPUTS];
      if (!names.length || names.length > max || !names.every((n) => pattern.test(n)))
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
