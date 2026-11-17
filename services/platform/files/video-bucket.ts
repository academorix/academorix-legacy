// Academorix file contract:
// Purpose: names the real video bucket per environment, its region and the two secrets that open it.
// Boundary: names only, never a value; the bucket map stays empty until infrastructure creates the bucket; secrets are read through readAppSecret.
// Runtime: encore service (files)
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { readAppSecret } from "../../lib/secrets";
import type { S3Target } from "./s3";

/*
 * Where the real match video bucket is, per environment (video-storage.ts
 * `S3MultipartVideoStorage`; docs/runbooks/video-storage.md). The names only, never a value:
 *
 *   VideoBucketAwsAccessKeyId / VideoBucketAwsSecretAccessKey   an IAM user limited to this one
 *       bucket; the owner keeps the values in Infisical and syncs them to Encore (no
 *       `encore secret set` by hand). Either one unset = no target = the storage refuses.
 *
 * The bucket name is not secret and lives in code, by Encore environment NAME exactly as
 * `SCAN_BUCKET_BY_ENV_NAME` in scan.ts does. It is EMPTY on purpose: infrastructure fills it when
 * the private bucket exists (the runbook), and the storage stays closed until then and until the
 * video privacy assessment is signed (`video.privacy.assessmentSigned`). The region is fixed: match
 * video is children's data and storage stays in the UAE.
 */

/** The only region the video bucket may live in (data residency: storage stays in the UAE). */
export const VIDEO_BUCKET_REGION = "me-central-1";

/** Video bucket names by Encore environment NAME. Empty until the buckets exist. */
export const VIDEO_BUCKET_BY_ENV_NAME: Readonly<Record<string, string>> = {};

/** The bucket for an Encore environment name; null = none yet. Exact names only. */
export function videoBucketFor(
  encoreEnvName: string,
  buckets: Readonly<Record<string, string>> = VIDEO_BUCKET_BY_ENV_NAME,
): string | null {
  return Object.hasOwn(buckets, encoreEnvName) && buckets[encoreEnvName]
    ? buckets[encoreEnvName]!
    : null;
}

const keyId = secret("VideoBucketAwsAccessKeyId");
const keySecret = secret("VideoBucketAwsSecretAccessKey");

/**
 * The video bucket's S3 target, or null until the environment has its bucket and both secrets.
 * `opts` is for tests (a made-up bucket map and fake keys); a real call passes nothing, and the
 * secrets then read as unset under `encore test` (readAppSecret).
 */
export function videoTarget(
  encoreEnvName: string = appMeta().environment.name,
  opts: {
    buckets?: Readonly<Record<string, string>>;
    accessKeyId?: string;
    secretAccessKey?: string;
  } = {},
): S3Target | null {
  const bucket = videoBucketFor(encoreEnvName, opts.buckets);
  const accessKeyId = opts.accessKeyId ?? readAppSecret(keyId) ?? "";
  const secretAccessKey = opts.secretAccessKey ?? readAppSecret(keySecret) ?? "";
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return { bucket, region: VIDEO_BUCKET_REGION, accessKeyId, secretAccessKey };
}
