import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import { errorClass, isObjectNotFound } from "../../files/services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { GcsError } from "../../files/functions/gcs-video.function";
import { getOrm } from "../../../database/orm";
import { SKILL_CLIP_PURPOSE } from "../functions/skill-clip-purpose.function";
import { inputUrlTtl } from "../../files/functions/video-job-ttl.function";
import {
  derivedDeletionStore,
  derivedVideoStore,
  isVideoStorageRefusal,
  MATCH_VIDEO_PURPOSE,
  videoStorage,
} from "../services/video-storage.service";

/*
 * Presigned URLs for one remote video job: the Cloud Run jobs (ADR 0073: the CPU job in Doha, or
 * with the owner's assessments the GPU job in the EU) and the superseded AWS Batch seam (ADR 0045,
 * history). The worker never holds bucket credentials: video-analysis asks here,
 * with the tenant and ids from its own job rows (never from the worker or a client), for
 *
 *   - short-lived GET URLs of the match video (`videoJobInputUrls`, 1 hour: the stored parts of the
 *     local fake, or one presigned GET of the real bucket's object; the storage seam makes them; the
 *     EU GPU job asks for 15 minutes, ADR 0073 addendum, and never gets longer than the hour), and
 *   - short-lived PUT URLs for the job's outputs (`videoJobOutputUrls`, 15 minutes). With the Doha
 *     store (provider "gcs", ADR 0073 phase B) they are create-only signed PUTs of
 *     `derived/<tenant uuid>/<job uuid>/<attempt>/<name>` in the Doha bucket, the content type and
 *     `x-goog-if-generation-match: 0` signed (the worker sends the answered `headers`); with the
 *     local fake, `<tenant uuid>/video-jobs/<job uuid>/<name>` in the private `care-files` bucket.
 *   - the GPU job's ONE input (`videoJobDerivedInputUrl`): a signed GET of the face-blurred copy a
 *     Doha CPU blur job wrote (`blurred.mp4` in that job's outputs), never of the original. The key
 *     is built here from the blur job's ids, never taken from a caller, so a `raw/` key can't be
 *     asked for. The GPU job never gets `videoJobInputUrls` (video-analysis batch-runner.ts).
 *
 * Objects stay in the app's buckets; the worker streams and keeps nothing. The result is read back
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

export { INPUT_URL_TTL_S } from "../../files/functions/video-job-ttl.function";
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
/** A blur job's outputs: the result and the face-blurred copy of the video (ADR 0073 phase B). */
const BLUR_OUTPUT_NAME = /^(result\.json|blurred\.mp4)$/;
/**
 * A match's analysis with the tracking store on, or a tracking rewrite (ADR 0080): the result and
 * the tracking file. Copied into the match's `video_tracking` slot before the job settles.
 */
const TRACKING_OUTPUT_NAMES = /^(result\.json|tracking\.parquet)$/;
/** The face-blurred copy a blur job writes beside its result; the GPU job's only input. */
export const BLURRED_NAME = "blurred.mp4";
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

/**
 * The content type a job output is written with: JSON for the result, Parquet for a tracking file,
 * MP4 for everything else.
 */
export const outputContentType = (name: string) =>
  name === "result.json"
    ? "application/json"
    : name === "tracking.parquet"
      ? "application/vnd.apache.parquet"
      : "video/mp4";

/** The attempt a Doha output belongs to (the job row's `attempts`, 1 or more), or a refusal. */
function attemptOf(attempt: number | undefined): number {
  if (attempt === undefined || !Number.isInteger(attempt) || attempt < 1 || attempt > 100)
    throw coded.invalidArgument("files_job_attempt_required", "the job's attempt is required");
  return attempt;
}

const uuidsOf = (tenantId: string, jobId: string): [string, string] => [
  fromPublicId("tenant", tenantId),
  fromPublicId("videoJob", jobId),
];

export const videoJobOutputUrls = api(
  { expose: false, sensitive: true, method: "POST", path: "/internal/files/video-jobs/outputs" },
  async (req: {
    tenantId: string;
    jobId: string;
    names: string[];
    /** A job that cuts clips (video-analysis decides it from the job's own kind). */
    clips?: boolean;
    /** A blur job: its result and the blurred copy (video-analysis decides it from the kind). */
    blur?: boolean;
    /**
     * A match with the tracking store on, or a tracking rewrite: its result and the tracking file
     * (video-analysis decides it from the job's kind and stored spec, ADR 0080).
     */
    tracking?: boolean;
    /** The job's current attempt (its row's `attempts`): the Doha outputs are kept per attempt. */
    attempt?: number;
  }): Promise<{
    urls: { name: string; url: string; headers?: Record<string, string> }[];
    expiresAt: string;
  }> =>
    guard(async () => {
      const prefix = jobPrefix(req.tenantId, req.jobId);
      const names = [...new Set(req.names)];
      const [pattern, max] = req.blur
        ? [BLUR_OUTPUT_NAME, 2]
        : req.clips
          ? [CLIP_OUTPUT_NAME, MAX_CLIP_OUTPUTS]
          : req.tracking
            ? [TRACKING_OUTPUT_NAMES, 2]
            : [OUTPUT_NAME, MAX_OUTPUTS];
      if (!names.length || names.length > max || !names.every((n) => pattern.test(n)))
        throw coded.invalidArgument("files_unknown_output_name", "unknown output name");
      const expiresAt = new Date(Date.now() + OUTPUT_URL_TTL_S * 1000).toISOString();
      const doha = await derivedVideoStore();
      if (doha) {
        const [t, j] = uuidsOf(req.tenantId, req.jobId);
        const urls = await doha.jobOutputPutUrls(
          t,
          j,
          attemptOf(req.attempt),
          names.map((name) => ({ name, contentType: outputContentType(name) })),
          OUTPUT_URL_TTL_S,
        );
        return { urls, expiresAt };
      }
      const urls = [];
      for (const name of names)
        urls.push({
          name,
          url: (await careFiles.signedUploadUrl(`${prefix}/${name}`, { ttl: OUTPUT_URL_TTL_S }))
            .url,
        });
      return { urls, expiresAt };
    }),
);

/**
 * One output a job wrote, at most `maxBytes`: from the Doha bucket's `derived/` (this attempt) with
 * the Doha store, else from `care-files`. Null when the job left no such file; `tooLarge` is
 * thrown for a larger one (never read whole).
 */
export async function readJobOutput(
  tenantId: string,
  jobId: string,
  attempt: number | undefined,
  name: string,
  maxBytes: number,
  tooLarge: () => Error,
): Promise<Buffer | null> {
  const doha = await derivedVideoStore();
  if (doha) {
    const [t, j] = uuidsOf(tenantId, jobId);
    try {
      return await doha.readJobOutput(t, j, attemptOf(attempt), name, maxBytes);
    } catch (e) {
      if (e instanceof GcsError && e.reason === "object_too_large") throw tooLarge();
      throw e;
    }
  }
  const key = `${jobPrefix(tenantId, jobId)}/${name}`;
  if (!(await careFiles.exists(key))) return null;
  if ((await careFiles.attrs(key)).size > maxBytes) throw tooLarge();
  return careFiles.download(key);
}

export const readVideoJobResult = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/result" },
  async (req: {
    tenantId: string;
    jobId: string;
    /** The attempt that wrote it (the job row's `attempts`): required with the Doha store. */
    attempt?: number;
  }): Promise<{ result: Record<string, unknown> | null }> =>
    guard(async () => {
      const bytes = await readJobOutput(
        req.tenantId,
        req.jobId,
        req.attempt,
        "result.json",
        MAX_RESULT_BYTES,
        () => coded.invalidArgument("files_result_too_large", "result too large"),
      );
      if (!bytes) return { result: null };
      try {
        const parsed: unknown = JSON.parse(bytes.toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error("not an object");
        return { result: parsed as Record<string, unknown> };
      } catch {
        throw coded.invalidArgument("files_result_is_not_json", "result is not JSON");
      }
    }),
);

/**
 * Remove everything one job wrote (result and any other output, every attempt), in `care-files`
 * and in the Doha bucket's `derived/`, whichever way the provider flag points. `keepBlurred` leaves
 * a blur job's blurred copy while it is still live (video-analysis decides it from its blur row);
 * the copy goes with the blur's own expiry, or the bucket's 2-day lifecycle. Idempotent.
 */
export const removeVideoJobOutputs = api(
  { expose: false, method: "POST", path: "/internal/files/video-jobs/outputs/remove" },
  async (req: {
    tenantId: string;
    jobId: string;
    keepBlurred?: boolean;
  }): Promise<{ removed: number }> =>
    guard(async () => {
      const keep = req.keepBlurred ? [BLURRED_NAME] : [];
      let removed = await removePrefix(
        `${jobPrefix(req.tenantId, req.jobId)}/`,
        careFilesOps,
        (n) => keep.some((k) => n.endsWith(`/${k}`)),
      );
      const doha = derivedDeletionStore();
      if (doha) {
        const [t, j] = uuidsOf(req.tenantId, req.jobId);
        try {
          removed += await doha.removeJobOutputs(t, j, keep);
        } catch (e) {
          // No Doha bucket in this environment: nothing of it to delete. Anything else is retried.
          if (!isVideoStorageRefusal(e)) throw e;
        }
      }
      return { removed };
    }),
);

/**
 * The GPU job's one input: a short signed GET of the face-blurred copy a Doha blur job wrote
 * (`blurred.mp4` among that job's outputs, at the attempt that wrote it). The key is built here
 * from the blur job's ids, never taken from a caller: a `raw/` original can't be asked for. Not
 * found when the copy is gone (the blur's expiry, the bucket's lifecycle). TTL: shorter than the
 * hour only (the GPU job asks 15 minutes). Internal only, no caller but video-analysis.
 */
export const videoJobDerivedInputUrl = api(
  {
    expose: false,
    sensitive: true,
    method: "POST",
    path: "/internal/files/video-jobs/derived-input",
  },
  async (req: {
    tenantId: string;
    /** The blur job that wrote the copy. */
    jobId: string;
    /** The blur job's attempt that wrote it. */
    attempt: number;
    ttlSeconds?: number;
  }): Promise<{ parts: VideoJobPartUrl[]; expiresAt: string }> =>
    guard(async () => {
      const ttl = inputUrlTtl(req.ttlSeconds);
      const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
      const doha = await derivedVideoStore();
      const missing = () =>
        coded.notFound("files_blurred_video_not_found", "the blurred video is not stored");
      if (doha) {
        const [t, j] = uuidsOf(req.tenantId, req.jobId);
        const part = await doha.derivedReadUrl(t, j, attemptOf(req.attempt), BLURRED_NAME, ttl);
        if (!part) throw missing();
        return { parts: [part], expiresAt };
      }
      const key = `${jobPrefix(req.tenantId, req.jobId)}/${BLURRED_NAME}`;
      if (!(await careFiles.exists(key))) throw missing();
      const sizeBytes = (await careFiles.attrs(key)).size;
      const url = (await careFiles.signedDownloadUrl(key, { ttl })).url;
      return { parts: [{ partNumber: 1, url, sizeBytes }], expiresAt };
    }),
);
