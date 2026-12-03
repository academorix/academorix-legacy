import { randomBytes } from "node:crypto";
import { mkdtemp, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import { careFiles } from "../../../infra/buckets";
import { uploadSlots } from "../../../infra/cache";
import { coded } from "#lib/errors";
import { uploadUrlFor } from "../../files/actions/upload-url";
import {
  GcsResumableVideoStorage,
  metadataIdentity,
  type GcsIdentity,
  type GcsVideoSource,
} from "../../files/functions/gcs-video.function";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  countPrefix,
  createMultipartUpload,
  deleteObject,
  deletePrefix,
  headObject,
  listMultipartUploads,
  listParts,
  presignGetObject,
  presignUploadPart,
  S3Error,
  type FetchLike,
  type S3Env,
} from "../../files/functions/s3-multipart.function";
import type { S3Target } from "../../files/functions/s3.function";
import { gcsVideoBucketFor, resolveVideoTarget, videoBucketFor } from "./video-bucket.service";

/*
 * Storage seam for the `match_video` and `skill_clip` file slots (video analysis phase 5a,
 * ADR 0041; endpoints in video-upload.ts and skill-clip.ts). Three implementations:
 *
 *  - `LocalFakeVideoStorage`, the one that runs everywhere today: one single-use part URL per part
 *    on our own API (`PUT /file-uploads?t=<token>`, the same 15-minute token scheme as every other
 *    upload), parts kept under `<object key>/p/<n>` in the private `care-files` bucket.
 *  - `S3MultipartVideoStorage`, the real private bucket in me-central-1 for 3 GB browser uploads:
 *    S3 multipart upload with presigned UploadPart links (60 minutes), resumable without a database
 *    column (the in-flight upload is found by its object key; only the missing parts get fresh
 *    links), the browser never needs an ETag (the server completes the upload with the ETags it
 *    lists). Built over platform/service-kit/sigv4.ts and s3-multipart.ts: no SDK. Superseded by the Doha store
 *    (ADR 0073: children's footage stays in GCP me-central1); kept refused, and kept in the
 *    deletion sweep, until a later step removes it.
 *  - `GcsResumableVideoStorage` (gcs-video.ts), the private bucket in GCP me-central1 (Doha), ADR
 *    0073: one GCS resumable session per object (size and type pinned, create only; the session
 *    URI goes to the uploader only, never logged or stored), short V4 signed reads, keyless (the
 *    runtime service account through the metadata server and IAM signBlob), and a bucket outside
 *    me-central1 refused both in config (video-bucket.ts) and by GCS's own answer.
 *
 * `videoStorage()` picks one from the global flag `video.storage.provider` ("fake" in every
 * environment). The real buckets stay CLOSED: every method of `S3MultipartVideoStorage` (and of
 * `GcsResumableVideoStorage`) but deletion refuses
 * with `files_video_storage_not_configured` unless ALL of these hold: the platform flag
 * `video.privacy.assessmentSigned` is on (an operator sets it only after the owner has signed the
 * video privacy assessment, apps/academorix/docs/src/internal/policies/dpia-video-analysis.md; off in every environment), the
 * environment has its bucket (video-bucket.ts, empty until infrastructure fills it) and its access
 * (S3: both bucket secrets; GCS: the runtime identity on GCP). A provider of "s3" or "gcs" with the
 * flag off refuses; it never falls back to the fake.
 * Nothing here is deployed or switched on by the code (apps/academorix/docs/src/internal/runbooks/video-storage.md).
 */

export const MATCH_VIDEO_PURPOSE = "match_video";
/** Part size for the local fake (under the 10 MB body cap of `PUT /file-uploads`). */
export const FAKE_PART_BYTES = 8 * 1024 * 1024;
export const VIDEO_STORAGE_NOT_CONFIGURED =
  "Match video storage is not configured until the video DPIA is signed";

/** The global flags behind the selection (named constants: the catalogue coverage scan reads them). */
export const VIDEO_PROVIDER_FLAG = "video.storage.provider";
export const VIDEO_PRIVACY_FLAG = "video.privacy.assessmentSigned";

const MIB = 1024 * 1024;
/** S3 limits: 5 MiB minimum part (but the last), 10 000 parts, 5 GiB a part. */
const S3_MAX_PART_BYTES = 5 * 1024 * MIB;
/** The real bucket's part size: 64 MiB, or more so a file never needs over 9000 parts. */
export const s3PartSizeFor = (sizeBytes: number): number =>
  Math.min(
    S3_MAX_PART_BYTES,
    Math.ceil(Math.max(64 * MIB, Math.ceil(sizeBytes / 9000)) / MIB) * MIB,
  );
/** How long a presigned UploadPart link works (a slow home connection needs the time). */
export const S3_PART_URL_TTL_S = 60 * 60;
/** How long a local fake part link works (the `uploadSlots` token's lifetime). */
export const FAKE_PART_URL_TTL_S = 15 * 60;

export interface VideoUploadPart {
  partNumber: number;
  url: string;
  sizeBytes: number;
}

/**
 * A GCS resumable session for one object (the Doha store): the bytes go to `url` in order, in
 * chunks of `chunkBytes` (a multiple of 256 KiB) but the last. The URL is a bearer credential: it
 * goes to the uploader in the response only, never into a log, a database row or a cache.
 */
export interface VideoResumableSession {
  url: string;
  chunkBytes: number;
}

export interface MatchVideoStorage {
  readonly name: "fake" | "s3" | "gcs";
  /** The part size this storage cuts a file of that size into (pure, never refuses). */
  partSizeFor(sizeBytes: number): number;
  /**
   * Refuses now (the one `files_video_storage_not_configured`) when the storage may not run, with
   * no side effect. A caller asks before it changes anything, so a refusal leaves everything as it was.
   */
  assertReady(): Promise<void>;
  /**
   * Start (or, for S3, resume) an upload. `parts` are the parts still to upload, each with a
   * link; `ttlSeconds` is how long those links work (the caller's `expiresAt`). The GCS store
   * answers no parts and one `resumable` session instead (sequential chunks); with neither, the
   * storage already holds the whole object.
   */
  createUpload(slot: {
    objectKey: string;
    mime: string;
    sizeBytes: number;
    /** The pending file row and its academy: a part is refused once the row is not pending. */
    fileId?: string;
    tenantId?: string;
    /** The uploader's browser origin (GCS binds the session's CORS answers to it); else none. */
    origin?: string;
  }): Promise<{
    uploadId: string;
    partSize: number;
    parts: VideoUploadPart[];
    ttlSeconds: number;
    resumable?: VideoResumableSession;
  }>;
  /** The stored size once every part is there, or null while a part is missing or the wrong size. */
  completedSize(objectKey: string, sizeBytes: number, partSize: number): Promise<number | null>;
  remove(objectKey: string, sizeBytes: number, partSize: number): Promise<void>;
  /**
   * Join the stored parts into one private local file (mode 0600) for the local video worker
   * (runner "rfdetr", a developer machine only); returns its path. The caller deletes it. Only
   * the local fake does this.
   */
  stageLocal(objectKey: string, sizeBytes: number, partSize: number, ext: string): Promise<string>;
  /** Short-lived GET links of a stored video for the GPU worker (ADR 0045): it never holds credentials. */
  readUrls(
    objectKey: string,
    sizeBytes: number,
    partSize: number,
    ttlSeconds: number,
  ): Promise<VideoUploadPart[]>;
  /**
   * Remove every video object of one academy (`<tenant uuid>/video/` and `<tenant uuid>/skills/`):
   * tenant erasure. The local fake removes its parts row by row elsewhere and does nothing here.
   * Returns how many objects and in-flight uploads went.
   */
  removeTenantObjects(tenantUuid: string): Promise<number>;
  /**
   * How many video objects and in-flight uploads of one academy are still under
   * `<tenant uuid>/video/` and `<tenant uuid>/skills/`, exactly what `removeTenantObjects` removes:
   * tenant erasure's proof that the video bucket is empty before the files receipt (the certificate
   * of erasure, ACA-854, lists the receipts). Refuses and fails as `removeTenantObjects` does. The
   * local fake keeps nothing there and answers 0.
   */
  countTenantObjects(tenantUuid: string): Promise<number>;
  /**
   * A stored video's bytes in order, for a copy the server makes itself (a session's recording filed as its match
   * video, ACA-2831): never handed to anyone, never logged. Refuses as every other read does.
   */
  readObject(
    objectKey: string,
    sizeBytes: number,
    partSize: number,
  ): Promise<AsyncIterable<Uint8Array>>;
  /**
   * Store a new video from bytes the server reads itself (a copy, ACA-2831), at most `maxBytes`; answers its size.
   * Create only: an object already under the key is refused. On any failure nothing is left under the key.
   */
  writeObject(
    slot: { objectKey: string; mime: string; tenantId: string },
    bytes: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<{ sizeBytes: number }>;
}

/** A copy larger than the slot may hold: nothing is kept. */
export const videoCopyTooLarge = () =>
  coded.invalidArgument(
    "files_session_video_too_large",
    "The recording is larger than a match video may be",
  );

/** A copy with no bytes: nothing is kept. */
export const videoCopyEmpty = () =>
  coded.failedPrecondition("files_session_video_empty", "The recording has no video in it");

const partCount = (sizeBytes: number, partSize: number) => Math.ceil(sizeBytes / partSize);
const partKey = (objectKey: string, n: number) => `${objectKey}/p/${n}`;
const partBytes = (sizeBytes: number, partSize: number, n: number) =>
  n < partCount(sizeBytes, partSize) ? partSize : sizeBytes - partSize * (n - 1);

/** The bucket keys of every part of a stored video (what `remove` deletes), for the cleanup outbox. */
export const videoPartKeys = (objectKey: string, sizeBytes: number, partSize: number): string[] =>
  Array.from({ length: partCount(sizeBytes, partSize) }, (_, i) => partKey(objectKey, i + 1));

export class LocalFakeVideoStorage implements MatchVideoStorage {
  readonly name = "fake" as const;

  async assertReady(): Promise<void> {}

  partSizeFor(): number {
    return FAKE_PART_BYTES;
  }

  async createUpload(slot: {
    objectKey: string;
    mime: string;
    sizeBytes: number;
    fileId?: string;
    tenantId?: string;
  }) {
    const parts: VideoUploadPart[] = [];
    const n = partCount(slot.sizeBytes, FAKE_PART_BYTES);
    for (let i = 1; i <= n; i++) {
      const size = i < n ? FAKE_PART_BYTES : slot.sizeBytes - FAKE_PART_BYTES * (n - 1);
      const token = randomBytes(32).toString("base64url");
      await uploadSlots.set(
        { token },
        {
          objectKey: partKey(slot.objectKey, i),
          mime: slot.mime,
          sizeBytes: size,
          ...(slot.fileId && slot.tenantId ? { fileId: slot.fileId, tenantId: slot.tenantId } : {}),
        },
      );
      parts.push({
        partNumber: i,
        url: uploadUrlFor(appMeta().apiBaseUrl, token),
        sizeBytes: size,
      });
    }
    return {
      uploadId: `fake-${randomBytes(8).toString("hex")}`,
      partSize: FAKE_PART_BYTES,
      parts,
      ttlSeconds: FAKE_PART_URL_TTL_S,
    };
  }

  async completedSize(objectKey: string, sizeBytes: number, partSize: number) {
    let total = 0;
    for (let i = 1; i <= partCount(sizeBytes, partSize); i++) {
      const k = partKey(objectKey, i);
      if (!(await careFiles.exists(k))) return null;
      total += (await careFiles.attrs(k)).size;
    }
    return total;
  }

  async stageLocal(objectKey: string, sizeBytes: number, partSize: number, ext: string) {
    const dir = await mkdtemp(join(tmpdir(), "academorix-video-stage-"));
    const path = join(dir, `match.${ext}`);
    const fh = await open(path, "w", 0o600);
    try {
      for (let i = 1; i <= partCount(sizeBytes, partSize); i++)
        await fh.write(await careFiles.download(partKey(objectKey, i)));
    } finally {
      await fh.close();
    }
    return path;
  }

  async remove(objectKey: string, sizeBytes: number, partSize: number) {
    for (let i = 1; i <= partCount(sizeBytes, partSize); i++) {
      const k = partKey(objectKey, i);
      // Deletion also runs through this class when the real bucket is the provider, over a file
      // that never had fake parts: nothing there is not a failure.
      if (!(await careFiles.exists(k))) continue;
      // A failed removal is an error, not a warning: the caller keeps the file's row (and the
      // match keeps its link), so the retention or erasure run tries again. A part left with no
      // row to find it by would outlive the 30-day promise.
      await careFiles.remove(k);
    }
  }

  async readUrls(objectKey: string, sizeBytes: number, partSize: number, ttlSeconds: number) {
    const sign = async (key: string) =>
      (await careFiles.signedDownloadUrl(key, { ttl: ttlSeconds })).url;
    const parts: VideoUploadPart[] = [];
    if (await careFiles.exists(objectKey)) {
      // One object.
      parts.push({ partNumber: 1, url: await sign(objectKey), sizeBytes });
    } else {
      // The part layout of the local storage (`<object key>/p/<n>`).
      const n = partCount(sizeBytes, partSize);
      for (let i = 1; i <= n; i++)
        parts.push({
          partNumber: i,
          url: await sign(partKey(objectKey, i)),
          sizeBytes: partBytes(sizeBytes, partSize, i),
        });
    }
    return parts;
  }

  /** The fake's parts are removed row by row (`remove`); there is no academy prefix to sweep. */
  async removeTenantObjects(): Promise<number> {
    return 0;
  }

  /**
   * Nothing here either, like `removeTenantObjects`: the fake's parts are `care-files` objects under
   * the academy prefix, which tenant erasure's own final listing of that bucket counts.
   */
  async countTenantObjects(): Promise<number> {
    return 0;
  }

  async readObject(objectKey: string, sizeBytes: number, partSize: number) {
    return fakeParts(objectKey, sizeBytes, partSize);
  }

  /** The bytes cut into this store's parts (`<object key>/p/<n>`, 8 MiB but the last), as an upload would leave them. */
  async writeObject(
    slot: { objectKey: string; mime: string; tenantId: string },
    bytes: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ) {
    const written: string[] = [];
    let pending: Uint8Array[] = [];
    let buffered = 0;
    let total = 0;
    /** Store the next part (`n` bytes of what is held); answers how many bytes are still held. */
    const flush = async (n: number): Promise<number> => {
      const all = Buffer.concat(pending);
      const key = partKey(slot.objectKey, written.length + 1);
      if (await careFiles.exists(key)) throw new Error("a video is already stored under this key");
      await careFiles.upload(key, all.subarray(0, n), { contentType: slot.mime });
      written.push(key);
      const rest = all.subarray(n);
      pending = rest.length ? [rest] : [];
      return rest.length;
    };
    try {
      for await (const chunk of bytes) {
        total += chunk.length;
        if (total > maxBytes) throw videoCopyTooLarge();
        pending.push(chunk);
        buffered += chunk.length;
        while (buffered >= FAKE_PART_BYTES) buffered = await flush(FAKE_PART_BYTES);
      }
      if (total === 0) throw videoCopyEmpty();
      if (buffered > 0) buffered = await flush(buffered);
    } catch (e) {
      for (const key of written) await careFiles.remove(key).catch(() => undefined);
      throw e;
    }
    return { sizeBytes: total };
  }
}

/** The local fake's stored bytes in order: one object, or its parts. */
async function* fakeParts(
  objectKey: string,
  sizeBytes: number,
  partSize: number,
): AsyncGenerator<Uint8Array> {
  if (await careFiles.exists(objectKey)) {
    yield await careFiles.download(objectKey);
    return;
  }
  for (let i = 1; i <= partCount(sizeBytes, partSize); i++)
    yield await careFiles.download(partKey(objectKey, i));
}

const refusal = () =>
  coded.failedPrecondition("files_video_storage_not_configured", VIDEO_STORAGE_NOT_CONFIGURED);

/** True for the real bucket's "not configured" refusal (and only that: a network error is not). */
export function isVideoStorageRefusal(e: unknown): boolean {
  if (!(e instanceof APIError)) return false;
  const fields = (e.details as { fields?: { message?: string }[] } | undefined)?.fields;
  return !!fields?.some((f) => f.message === "files_video_storage_not_configured");
}

/**
 * What the real storage needs before it answers anything (`S3MultipartVideoStorage` takes it from
 * a function, so tests inject a made-up bucket, fake keys and a fake S3 `fetch`).
 */
export interface VideoS3Source {
  /** `video.privacy.assessmentSigned`. */
  privacySigned: boolean;
  /** The bucket and its credentials (video-bucket.ts `resolveVideoTarget`); null while either is missing. */
  target: S3Target | null;
  /**
   * This environment has a bucket in the map. With no target, a mapped bucket means the keys are
   * unreadable (a bad secret sync): deletion must fail and be retried, not read as "nothing there".
   */
  bucketMapped?: boolean;
  fetch?: FetchLike;
  now?: () => Date;
}

/** `video.privacy.assessmentSigned` from the flag store; false when it can't be read. */
async function privacyAssessmentSigned(): Promise<boolean> {
  try {
    const f = await config.platformCapabilityFlag({ key: VIDEO_PRIVACY_FLAG });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

const defaultSource = async (): Promise<VideoS3Source> => ({
  privacySigned: await privacyAssessmentSigned(),
  // Keyless on a self-host (the instance role); a key pair only where one is set elsewhere.
  target: await resolveVideoTarget().catch(() => null),
  bucketMapped: videoBucketFor(appMeta().environment.name) !== null,
});

const VIDEO_PREFIXES = ["video", "skills"] as const;
const TENANT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The real bucket's storage. Refuses every call with `files_video_storage_not_configured` until
 * the video privacy assessment is signed, the environment has its bucket and both secrets exist
 * (see the header). The one exception is deletion (`remove`, `removeTenantObjects`): it needs the
 * bucket and keys only, so switching the assessment off later can never trap video that must be
 * purged or erased (owner-facing decision, 17 Nov). Resumable by object key: no database column.
 */
export class S3MultipartVideoStorage implements MatchVideoStorage {
  readonly name = "s3" as const;

  constructor(private readonly source: () => Promise<VideoS3Source> = defaultSource) {}

  /**
   * The S3 environment, or the one refusal (the same answer whichever condition is missing).
   * `forDeletion` drops the privacy condition only: closing the switch must never leave children's
   * video that no purge or erasure can reach, so removal needs just the bucket and the keys.
   */
  private async env(forDeletion = false): Promise<S3Env> {
    let s: VideoS3Source;
    try {
      s = await this.source();
    } catch {
      throw refusal();
    }
    // A bucket is mapped but its keys are unreadable: deleting must not read as "nothing to delete".
    if (forDeletion && !s.target && s.bucketMapped === true)
      throw new Error("the video bucket's keys are unreadable: deletion will be retried");
    if ((!forDeletion && s.privacySigned !== true) || !s.target) throw refusal();
    return {
      target: s.target,
      ...(s.fetch ? { fetch: s.fetch } : {}),
      ...(s.now ? { now: s.now } : {}),
    };
  }

  async assertReady(): Promise<void> {
    await this.env();
  }

  partSizeFor(sizeBytes: number): number {
    return s3PartSizeFor(sizeBytes);
  }

  /** The newest in-flight upload of exactly this key, or null. */
  private async inFlight(env: S3Env, objectKey: string) {
    const mine = (await listMultipartUploads(env, objectKey)).filter((u) => u.key === objectKey);
    mine.sort((a, b) => (a.initiated < b.initiated ? 1 : a.initiated > b.initiated ? -1 : 0));
    return mine[0] ?? null;
  }

  async createUpload(slot: { objectKey: string; mime: string; sizeBytes: number }) {
    const env = await this.env();
    const partSize = this.partSizeFor(slot.sizeBytes);
    const n = partCount(slot.sizeBytes, partSize);
    let upload = await this.inFlight(env, slot.objectKey);
    if (!upload) {
      // Nothing in flight: either the object is already complete (a retry after the join), or new.
      const done = await headObject(env, slot.objectKey);
      if (done?.size === slot.sizeBytes)
        return { uploadId: "s3-complete", partSize, parts: [], ttlSeconds: S3_PART_URL_TTL_S };
      const uploadId = await createMultipartUpload(env, slot.objectKey, slot.mime);
      upload = { key: slot.objectKey, uploadId, initiated: "" };
    }
    const have = new Map(
      (await listParts(env, slot.objectKey, upload.uploadId)).map((p) => [p.partNumber, p.size]),
    );
    const parts: VideoUploadPart[] = [];
    for (let i = 1; i <= n; i++) {
      const size = partBytes(slot.sizeBytes, partSize, i);
      if (have.get(i) === size) continue;
      parts.push({
        partNumber: i,
        url: presignUploadPart(env, slot.objectKey, upload.uploadId, i, S3_PART_URL_TTL_S, size),
        sizeBytes: size,
      });
    }
    return { uploadId: upload.uploadId, partSize, parts, ttlSeconds: S3_PART_URL_TTL_S };
  }

  async completedSize(objectKey: string, sizeBytes: number, partSize: number) {
    const env = await this.env();
    const upload = await this.inFlight(env, objectKey);
    if (!upload) return (await headObject(env, objectKey))?.size ?? null;
    const n = partCount(sizeBytes, partSize);
    const have = new Map(
      (await listParts(env, objectKey, upload.uploadId)).map((p) => [p.partNumber, p]),
    );
    const joined: { partNumber: number; etag: string }[] = [];
    for (let i = 1; i <= n; i++) {
      const p = have.get(i);
      if (!p || p.size !== partBytes(sizeBytes, partSize, i)) return null;
      joined.push({ partNumber: i, etag: p.etag });
    }
    try {
      await completeMultipartUpload(env, objectKey, upload.uploadId, joined);
    } catch (e) {
      // A second request joined it first: the object is there, so answer as a repeat would.
      if (!(e instanceof S3Error && e.s3Code === "NoSuchUpload")) throw e;
    }
    return (await headObject(env, objectKey))?.size ?? null;
  }

  async remove(objectKey: string, _sizeBytes?: number, _partSize?: number) {
    const env = await this.env(true);
    for (const u of await listMultipartUploads(env, objectKey))
      if (u.key === objectKey) await abortMultipartUpload(env, u.key, u.uploadId);
    await deleteObject(env, objectKey);
  }

  async stageLocal(
    _objectKey?: string,
    _sizeBytes?: number,
    _partSize?: number,
    _ext?: string,
  ): Promise<string> {
    await this.env();
    throw coded.failedPrecondition(
      "files_local_video_staging_runs_on_developer_machine",
      "Local video staging runs on a developer machine only",
    );
  }

  async readUrls(objectKey: string, sizeBytes: number, _partSize: number, ttlSeconds: number) {
    const env = await this.env();
    return [{ partNumber: 1, url: presignGetObject(env, objectKey, ttlSeconds), sizeBytes }];
  }

  async removeTenantObjects(tenantUuid: string) {
    const env = await this.env(true);
    // Never an empty or partial prefix: it would sweep other academies' video.
    if (!TENANT_UUID.test(tenantUuid)) throw new Error("removeTenantObjects needs a tenant uuid");
    let removed = 0;
    for (const p of VIDEO_PREFIXES) removed += await deletePrefix(env, `${tenantUuid}/${p}/`);
    return removed;
  }

  async countTenantObjects(tenantUuid: string) {
    const env = await this.env(true);
    // The same prefixes `removeTenantObjects` removes, never a wider one.
    if (!TENANT_UUID.test(tenantUuid)) throw new Error("countTenantObjects needs a tenant uuid");
    let left = 0;
    for (const p of VIDEO_PREFIXES) left += await countPrefix(env, `${tenantUuid}/${p}/`);
    return left;
  }

  /**
   * The superseded bucket (ADR 0073) never takes a server-side copy: a session's recording is filed only into the
   * Doha store or the local fake.
   */
  async readObject(): Promise<AsyncIterable<Uint8Array>> {
    await this.env();
    throw supersededCopy();
  }

  async writeObject(): Promise<{ sizeBytes: number }> {
    await this.env();
    throw supersededCopy();
  }
}

const supersededCopy = () =>
  coded.failedPrecondition(
    "files_video_copy_needs_doha_store",
    "A recording is copied into the Doha video store only",
  );

let gcsIdentity: GcsIdentity | null = null;

/**
 * What the Doha store needs, from this environment: the privacy flag, the environment's bucket
 * (video-bucket.ts, validated to me-central1) and, on GCP only, the runtime identity (metadata
 * server; no key). Anywhere else there is no identity, so the store refuses.
 */
const gcsSource = async (): Promise<GcsVideoSource> => ({
  privacySigned: await privacyAssessmentSigned(),
  bucket: gcsVideoBucketFor(appMeta().environment.name),
  identity: appMeta().environment.cloud === "gcp" ? (gcsIdentity ??= metadataIdentity()) : null,
});

const gcsRefusals = {
  notConfigured: refusal,
  localOnly: () =>
    coded.failedPrecondition(
      "files_local_video_staging_runs_on_developer_machine",
      "Local video staging runs on a developer machine only",
    ),
};

/** The Doha store over this environment's source (or, in tests, an injected one). */
export const gcsVideoStorage = (
  source: () => Promise<GcsVideoSource> = gcsSource,
): GcsResumableVideoStorage =>
  new GcsResumableVideoStorage(source, gcsRefusals, (t) => fromPublicId("tenant", t));

let testStorage: MatchVideoStorage | null = null;

/** Tests only: the storage `videoStorage()` returns (e.g. the real class over a fake S3), or null. */
export function setVideoStorageForTests(s: MatchVideoStorage | null): void {
  if (appMeta().environment.type !== "test")
    throw new Error("setVideoStorageForTests is for tests only");
  testStorage = s;
}

let fake: LocalFakeVideoStorage | null = null;
let s3: S3MultipartVideoStorage | null = null;
let gcs: GcsResumableVideoStorage | null = null;

/** Every store, by name (one instance each). */
const storeNamed = (name: MatchVideoStorage["name"]): MatchVideoStorage =>
  name === "fake"
    ? (fake ??= new LocalFakeVideoStorage())
    : name === "s3"
      ? (s3 ??= new S3MultipartVideoStorage())
      : (gcs ??= gcsVideoStorage());
const REAL_STORES = ["s3", "gcs"] as const;

/**
 * The storage in use, from the global flag `video.storage.provider`: the local fake ("fake", the
 * default everywhere), the Doha bucket ("gcs", ADR 0073) or the superseded S3 bucket ("s3"); both
 * real ones still refuse until they may run. When
 * the flag store can't be read the answer is a refusal, never a guess: a wrong guess would leave
 * real video in the bucket undeleted.
 */
export async function videoStorage(): Promise<MatchVideoStorage> {
  if (testStorage) return testStorage;
  const p = await config.platformCapabilityText({ key: VIDEO_PROVIDER_FLAG });
  if (p.source !== "store") throw refusal();
  if (p.value === "fake" || p.value === "s3" || p.value === "gcs") return storeNamed(p.value);
  throw refusal();
}

/**
 * Where job outputs and the blurred copy live (ADR 0073 phase B): the Doha bucket's `derived/`
 * prefix when the provider is the Doha store ("gcs"), else null (the local fake keeps them in
 * `care-files` under `<tenant uuid>/video-jobs/`, video-job-files.ts). A provider flag that can't be
 * read is a refusal, as for `videoStorage()`.
 */
export async function derivedVideoStore(): Promise<GcsResumableVideoStorage | null> {
  const s = await videoStorage();
  return s instanceof GcsResumableVideoStorage ? s : null;
}

/**
 * The Doha store for DELETING `derived/` objects, whatever the provider flag says (a flag rolled
 * back to "fake" must never leave a blurred copy or an output in the bucket): the test's store when
 * it is a Doha store, else this environment's. Its own refusal (no bucket here) means nothing to
 * delete; the caller skips it.
 */
export function derivedDeletionStore(): GcsResumableVideoStorage | null {
  if (testStorage) return testStorage instanceof GcsResumableVideoStorage ? testStorage : null;
  return (gcs ??= gcsVideoStorage());
}

/**
 * The storage for DELETING video (a purge, a replaced pending upload, a removed file, tenant
 * erasure): the one the provider flag picks, and every other store too whenever it is set up.
 * Rolling `video.storage.provider` from one value to another must never leave children's video in
 * a bucket. A real bucket that is not set up has nothing to delete
 * (its refusal is skipped); a real storage error is not (the caller retries).
 */
export async function videoDeletionStorage(): Promise<MatchVideoStorage> {
  if (testStorage) return testStorage;
  // Deletion never depends on the flag being readable or valid: if it is not, delete through both
  // storages (the fake as the primary, the real bucket as its sweep) rather than stall a purge.
  let primary: MatchVideoStorage;
  try {
    primary = await videoStorage();
  } catch (e) {
    warn("files: the video provider flag is unreadable; deleting through both storages", {
      error: e instanceof Error ? e.message : String(e),
    });
    primary = fake ??= new LocalFakeVideoStorage();
  }
  // Whichever one the flag picks, deletion reaches the others too: rolling the flag any way must
  // never leave a part (the fake's, in the private bucket) or an object (a real one) behind.
  return withRealBucketDeletion(
    primary,
    ...(["fake", ...REAL_STORES] as const)
      .filter((n) => n !== primary.name)
      .map((n) => storeNamed(n)),
  );
}

/**
 * `primary`, whose deletions also reach each of `others` (the other stores). A store that is not
 * set up is skipped there; any other error throws. Exported for tests.
 */
export function withRealBucketDeletion(
  primary: MatchVideoStorage,
  ...others: MatchVideoStorage[]
): MatchVideoStorage {
  const alsoReal = async <T>(run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (e) {
      if (isVideoStorageRefusal(e)) return null;
      throw e;
    }
  };
  return {
    name: primary.name,
    partSizeFor: (n) => primary.partSizeFor(n),
    assertReady: () => primary.assertReady(),
    createUpload: (slot) => primary.createUpload(slot),
    completedSize: (k, size, part) => primary.completedSize(k, size, part),
    stageLocal: (k, size, part, ext) => primary.stageLocal(k, size, part, ext),
    readUrls: (k, size, part, ttl) => primary.readUrls(k, size, part, ttl),
    readObject: (k, size, part) => primary.readObject(k, size, part),
    writeObject: (slot, bytes, max) => primary.writeObject(slot, bytes, max),
    async remove(k, size, part) {
      await primary.remove(k, size, part);
      // Each other storage removes with ITS OWN part layout: the fake keeps 8 MiB parts, S3 64 MiB
      // or more, GCS one object, so the caller's part size (the primary's) would leave most of a
      // fake-stored file's parts behind when the provider is a real bucket (K10).
      for (const real of others) await alsoReal(() => real.remove(k, size, real.partSizeFor(size)));
    },
    async removeTenantObjects(tenantUuid) {
      let n = await primary.removeTenantObjects(tenantUuid);
      for (const real of others)
        n += (await alsoReal(() => real.removeTenantObjects(tenantUuid))) ?? 0;
      return n;
    },
    async countTenantObjects(tenantUuid) {
      let n = await primary.countTenantObjects(tenantUuid);
      for (const real of others)
        n += (await alsoReal(() => real.countTenantObjects(tenantUuid))) ?? 0;
      return n;
    },
  };
}

/**
 * Remove a stored video from the real buckets only (S3 and the Doha GCS bucket), whichever way the
 * provider flag points (or from a test's storage), each with its own part layout (K10). The local
 * fake's parts in `care-files` are not touched here: the callers remove those key by key
 * (`videoPartKeys`) and record a delete that still fails for the cleanup sweep (C-12,
 * object-cleanup.ts). A real bucket that is not set up has nothing to delete, so its refusal is
 * skipped unless the provider flag picks it; any other error throws, so the caller keeps its rows
 * and retries.
 */
export async function removeFromVideoBucket(objectKey: string, sizeBytes: number): Promise<void> {
  if (testStorage) {
    await testStorage.remove(objectKey, sizeBytes, testStorage.partSizeFor(sizeBytes));
    return;
  }
  let primaryName: MatchVideoStorage["name"] | null = null;
  try {
    primaryName = (await videoStorage()).name;
  } catch (e) {
    // Deletion never depends on the flag being readable: sweep the real bucket as the fallback does.
    warn("files: the video provider flag is unreadable; deleting through both storages", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  for (const name of REAL_STORES) {
    const real = storeNamed(name);
    try {
      await real.remove(objectKey, sizeBytes, real.partSizeFor(sizeBytes));
    } catch (e) {
      if (primaryName === name || !isVideoStorageRefusal(e)) throw e;
    }
  }
}
