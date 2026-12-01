// Academorix file contract:
// Purpose: names the real video buckets per environment and their region: the Doha GCS bucket (validated to me-central1) and the superseded S3 bucket with the two secrets that open it.
// Boundary: names only, never a value; both bucket maps stay empty until infrastructure creates the bucket; the GCS bucket needs no secret (runtime identity); S3 secrets are read through readAppSecret.
// Runtime: encore service (files)
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md, apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import { appMeta } from "encore.dev";

import { readAppSecret } from "#lib/secrets";
import {
  checkGcsVideoBuckets,
  type GcsVideoBucket,
} from "../../files/functions/gcs-video.function";
import type { S3Target } from "../../files/functions/s3.function";
import {
  videoBucketAwsAccessKeyId as keyId,
  videoBucketAwsSecretAccessKey as keySecret,
} from "../../../infra/secrets";

/*
 * The Doha bucket (ADR 0073, `video.storage.provider` = "gcs"; gcs-video.ts): a private GCS bucket
 * in GCP me-central1 per Encore environment NAME. No secret: the service acts as its own runtime
 * service account (metadata server), which infrastructure grants object access on this bucket
 * only. The map is EMPTY on purpose until infrastructure creates the bucket (runbook), and it is
 * validated when this module loads: an entry whose location is not exactly "me-central1", or whose
 * name is not a bucket name, throws, so the files service does not start with video pointed at
 * another region. The store also asks GCS where the bucket really is before its first use.
 */
export const VIDEO_GCS_BUCKET_BY_ENV_NAME: Readonly<Record<string, GcsVideoBucket>> =
  checkGcsVideoBuckets({});

/** The Doha bucket for an Encore environment name; null = none yet. Exact names only. */
export function gcsVideoBucketFor(
  encoreEnvName: string,
  buckets: Readonly<Record<string, GcsVideoBucket>> = VIDEO_GCS_BUCKET_BY_ENV_NAME,
): GcsVideoBucket | null {
  const map = checkGcsVideoBuckets(buckets);
  return Object.hasOwn(map, encoreEnvName) ? map[encoreEnvName]! : null;
}

/*
 * The superseded S3 bucket (ADR 0045, replaced by ADR 0073; refused everywhere, kept until a later
 * step removes it). Where the real match video bucket is, per environment (video-storage.ts
 * `S3MultipartVideoStorage`; apps/academorix/help/src/internal/runbooks/video-storage.md). The names only, never a value:
 *
 *   VideoBucketAwsAccessKeyId / VideoBucketAwsSecretAccessKey   an IAM user limited to this one
 *       bucket; the owner keeps the values in Infisical and syncs them to Encore (no
 *       `encore secret set` by hand). Either one unset = no target = the storage refuses.
 *
 * The bucket name is not secret and lives in code, by Encore environment NAME exactly as
 * `SCAN_BUCKET_BY_ENV_NAME` in scan.ts does. It is EMPTY on purpose: infrastructure fills it when
 * the private bucket exists (the runbook), and the storage stays closed until then and until the
 * video privacy assessment is signed (`video.privacy.assessmentSigned`). The region is fixed for this
 * superseded bucket only. Match video is children's data and is stored in Qatar (Doha), in the GCS
 * bucket above (ADR 0073); history: ADR 0045 planned to keep it in the UAE in this bucket.
 */

/** The only region the superseded S3 bucket may live in (history: ADR 0045's UAE plan). */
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
