// Academorix file contract:
// Purpose: names the real video buckets per environment and their region: the Doha GCS bucket (validated to me-central1) and the S3 bucket, opened by its key pair where one is configured outside a self-host, otherwise keyless by the runtime's role (on a self-host the EC2 instance role in the configured self-host region, never IAM user keys).
// Boundary: names only, never a value; both bucket maps stay empty until infrastructure creates the bucket; the GCS bucket needs no secret (runtime identity); S3 secrets are read through readAppSecret; keyless credentials come from #lib/aws-runtime-credentials and are never logged.
// Runtime: encore service (files)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md, apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { activeCloudRegion } from "@academorix/domain";
import { appMeta } from "encore.dev";

import {
  runningSelfHosted,
  runtimeCredentials,
  RuntimeCredentials,
  SELFHOST_REGION_ENV as AWS_REGION_ENV,
  type AwsCredentials,
} from "#lib/aws-runtime-credentials";
import { SELFHOST_REGION_ENV as HOST_REGION_ENV } from "#lib/selfhost-region";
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

/** The process variables (the host region, the self-host marker, `AWS_REGION`). */
const env = () => process.env as Record<string, string | undefined>;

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
 * `S3MultipartVideoStorage`; apps/academorix/docs/src/internal/runbooks/video-storage.md). The names only, never a value:
 *
 *   VideoBucketAwsAccessKeyId / VideoBucketAwsSecretAccessKey   an IAM user limited to this one
 *       bucket; the owner keeps the values in Infisical and syncs them to Encore (no
 *       `encore secret set` by hand). Either one unset = no target = the storage refuses.
 *
 * The bucket name is not secret and lives in code, by Encore environment NAME exactly as
 * `SCAN_BUCKET_BY_ENV_NAME` in scan.ts does. It is EMPTY on purpose: infrastructure fills it when
 * the private bucket exists (the runbook), and the storage stays closed until then and until the
 * video privacy assessment is signed (`video.privacy.assessmentSigned`). Its region is the cell's
 * ACTIVE region (ACA-3982, `videoBucketRegion`), never a fixed one. Match video is children's data
 * and is stored in the GCS bucket above (ADR 0073); history: ADR 0045 planned this bucket.
 */

/**
 * The region of the S3 video bucket for this cell (ACA-3982): the region model's one active region
 * (`activeCloudRegion` in @academorix/domain). Off a self-host: the cloud region of the data region
 * serving the environment name. On a self-host (the marker or the name, `runningSelfHosted`): the
 * host's `ACADEMORIX_SELFHOST_REGION` when the model knows it, and, when `AWS_REGION` is set as well
 * (`academorix-up` writes both from the stack's `-c region`), only while the two agree. Null = refused
 * (no target, no upload): unset, unknown or disagreeing, never a default region.
 */
export function videoBucketRegion(
  encoreEnvName: string,
  runtimeEnv: Record<string, string | undefined>,
): string | null {
  const selfHosted = runningSelfHosted(runtimeEnv, encoreEnvName);
  if (!selfHosted) return activeCloudRegion(encoreEnvName, undefined);
  const active = activeCloudRegion(encoreEnvName, runtimeEnv[HOST_REGION_ENV], { selfHosted });
  if (!active) return null;
  const aws = runtimeEnv[AWS_REGION_ENV]?.trim().toLowerCase();
  return aws && aws !== active ? null : active;
}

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
    /** The process variables the region is read from; defaults to `process.env`. */
    env?: Record<string, string | undefined>;
  } = {},
): S3Target | null {
  const bucket = videoBucketFor(encoreEnvName, opts.buckets);
  const accessKeyId = opts.accessKeyId ?? readAppSecret(keyId) ?? "";
  const secretAccessKey = opts.secretAccessKey ?? readAppSecret(keySecret) ?? "";
  const region = videoBucketRegion(encoreEnvName, opts.env ?? env());
  if (!bucket || !accessKeyId || !secretAccessKey || !region) return null;
  return { bucket, region, accessKeyId, secretAccessKey };
}

/*
 * Keyless (ACA-3137 x7, CTO 3 Dec): production-selfhost's boundary forbids IAM users and access keys,
 * so on a self-host the key pair is never used, even when set: the files service takes the EC2
 * instance role's credentials (IMDSv2; the host role's `VideoObjects` / `VideoList` grants and the
 * data key via S3, infra/selfhost app-stack.ts), in the configured self-host region (`AWS_REGION`,
 * written by `academorix-up`; unset or not a self-host region = refused, never a default region). Elsewhere the key pair is used only where both
 * secrets are explicitly set; with them empty the runtime's own role is used (ECS / EKS container
 * credentials or IRSA; never IMDS off a self-host). No bucket, or no identity, = null = refused.
 */

/** Where the target's credentials come from (tests). */
export interface VideoTargetDeps {
  buckets?: Readonly<Record<string, string>>;
  accessKeyId?: string;
  secretAccessKey?: string;
  /** `ACADEMORIX_SELFHOST` and the AWS runtime variables; defaults to `process.env`. */
  env?: Record<string, string | undefined>;
  /** The runtime's credentials; defaults to one cached {@link RuntimeCredentials} per process. */
  credentials?: () => Promise<AwsCredentials | null>;
}

let keyless: RuntimeCredentials | null = null;
/** One cached keyless identity per process, in the region the target was resolved for. */
const defaultCredentials = (region: string) =>
  (keyless ??= new RuntimeCredentials(() =>
    runtimeCredentials({
      env: env(),
      send: (u, i) => fetch(u, i),
      region,
      imds: runningSelfHosted(env(), appMeta().environment.name),
      sessionName: "academorix-files-video",
    }),
  )).get();

/**
 * The video bucket's S3 target with its credentials, or null until the environment has its bucket
 * and an identity (see above). Async: keyless credentials are fetched (and cached) on demand.
 */
export async function resolveVideoTarget(
  encoreEnvName: string = appMeta().environment.name,
  deps: VideoTargetDeps = {},
): Promise<S3Target | null> {
  const bucket = videoBucketFor(encoreEnvName, deps.buckets);
  if (!bucket) return null;
  const runtimeEnv = deps.env ?? env();
  const selfHosted = runningSelfHosted(runtimeEnv, encoreEnvName);
  if (!selfHosted) {
    const keyed = videoTarget(encoreEnvName, deps);
    if (keyed) return keyed;
  }
  // The bucket lives in the cell's active region (ACA-3982); without one, refuse.
  const region = videoBucketRegion(encoreEnvName, runtimeEnv);
  if (!region) return null;
  const c = await (deps.credentials ?? (() => defaultCredentials(region)))();
  if (!c) return null;
  return {
    bucket,
    region,
    accessKeyId: c.accessKeyId,
    secretAccessKey: c.secretAccessKey,
    ...(c.sessionToken ? { sessionToken: c.sessionToken } : {}),
  };
}
