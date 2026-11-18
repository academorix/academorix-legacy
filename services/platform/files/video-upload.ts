import {
  storageRefusalBytes,
  VIDEO_MAX_UPLOAD_BYTES,
  VIDEO_UPLOAD_MIMES,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { assertStorageRoom } from "../../lib/plan-limits";
import { fileWire, type StoredFileWire } from "./api";
import { FileRow } from "./entities";
import { attemptCleanup, cleanupRows, recordCleanup, type CleanupKey } from "./object-cleanup";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import {
  FAKE_PART_BYTES,
  MATCH_VIDEO_PURPOSE,
  videoPartKeys,
  videoStorage,
  type VideoUploadPart,
} from "./video-storage";

/*
 * The `match_video` file slot (video analysis phase 5a, ADR 0041): a coach's recorded match,
 * uploaded in parts straight to private storage with single-use signed part URLs. Only the
 * video-analysis service asks for one (internal endpoints, as the coach), and it owns the slot
 * (`ownerId` = the match). The raw video is never downloadable from here — `downloadUrl` refuses
 * the purpose for everyone, its uploader too — and is purged after 30 days by its owner
 * (`removeOwnedFiles`). The worker reads it by object key inside the private bucket.
 * The storage behind it is the seam in video-storage.ts (the local fake only, before the DPIA).
 */

const UPLOAD_TTL_S = 15 * 60;

/**
 * The slot's owner: a match under analysis (`vmt_`) or, for trial-day assessment
 * (video.trialDay), a trial session's video (`vts_`). Both are video-analysis records; anything
 * else is refused.
 */
function checkVideoOwner(ownerId: string): void {
  if (typeof ownerId === "string" && ownerId.startsWith("vts_"))
    fromPublicId("videoTrialSession", ownerId);
  else fromPublicId("videoMatch", ownerId);
}

/** Bytes the academy keeps (inside `withTenant`); quarantined files were removed from the bucket. */
async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

/**
 * The care-files keys of a stored video's parts, as cleanup entries (`removeObjectsStrict`
 * treats a part that never arrived as already gone).
 */
export const videoPartCleanup = (f: { objectKey: string; sizeBytes: number }): CleanupKey[] =>
  videoPartKeys(f.objectKey, f.sizeBytes, FAKE_PART_BYTES).map((objectKey) => ({
    bucket: "care-files" as const,
    objectKey,
  }));

/**
 * Remove the owner's pending uploads of one purpose, rows now and parts after the commit (inside
 * `withTenant`). The parts' keys are recorded in `object_cleanup` in the SAME transaction as the
 * row delete (C-12), and also pushed onto `sink`: the caller tries the removal with
 * `attemptCleanup(sink)` once its transaction has committed; a failure leaves the entry for the
 * hourly sweep. A part that never arrived counts as already gone.
 */
export async function removePending(
  em: EntityManager,
  tenantId: string,
  ownerId: string,
  purpose: string,
  sink: CleanupKey[],
  createdBefore?: Date,
): Promise<number> {
  const rows = await em.find(FileRow, {
    ownerId,
    purpose,
    status: "pending",
    ...(createdBefore ? { createdAt: { $lt: createdBefore } } : {}),
  });
  await recordVideoParts(em, tenantId, rows, sink);
  if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
  return rows.length;
}

/** Record the parts of these video rows (reason `video_purge`) and queue them on `sink`. */
export async function recordVideoParts(
  em: EntityManager,
  tenantId: string,
  rows: readonly { objectKey: string; sizeBytes: number }[],
  sink: CleanupKey[],
): Promise<void> {
  const keys = rows.flatMap(videoPartCleanup);
  if (!keys.length) return;
  await recordCleanup(em, cleanupRows(tenantId, "video_purge", keys));
  sink.push(...keys);
}

export interface VideoUploadWire {
  file: StoredFileWire;
  uploadId: string;
  partSize: number;
  parts: VideoUploadPart[];
  expiresAt: string;
}

/**
 * A signed multipart upload for a match's raw video (video-analysis asks as the coach). One slot
 * per match: asking again for the same match while it is pending replaces the pending upload.
 */
export const requestVideoUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-uploads",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    name: string;
    mime: string;
    sizeBytes: number;
  }): Promise<VideoUploadWire> =>
    guard(async () => {
      const a = tenantCaller();
      checkVideoOwner(req.ownerId);
      if (!(VIDEO_UPLOAD_MIMES as readonly string[]).includes(req.mime))
        throw coded.invalidArgument("files_upload_mp4_or_mov_video", "Upload an MP4 or MOV video");
      if (!Number.isInteger(req.sizeBytes) || req.sizeBytes <= 0)
        throw coded.invalidArgument(
          "files_sizebytes_must_be_positive_whole_number",
          "sizeBytes must be a positive whole number",
        );
      if (req.sizeBytes > VIDEO_MAX_UPLOAD_BYTES)
        throw coded.invalidArgument(
          "files_video_is_larger_than_8_gb",
          "The video is larger than 8 GB",
        );
      const name = (req.name ?? "").trim().slice(0, 200) || "match video";
      const storage = videoStorage();
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const id = newPublicId("file");
      const objectKey = `${fromPublicId("tenant", a.tenantID)}/video/${fromPublicId("file", id)}`;
      const stale: CleanupKey[] = [];
      const f = await withTenant(await getOrm(), a, async (em) => {
        // A pending upload for the same match is replaced: its uploaded parts go with its row, or
        // they would stay in the bucket with no row any purge could find (children on video).
        await removePending(em, a.tenantID, req.ownerId, MATCH_VIDEO_PURPOSE, stale);
        if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), req.sizeBytes);
        return em.create(FileRow, {
          id: id as never,
          tenantId: a.tenantID as never,
          purpose: MATCH_VIDEO_PURPOSE,
          ownerId: req.ownerId,
          name,
          mime: req.mime,
          sizeBytes: req.sizeBytes,
          sha256: null,
          objectKey,
          status: "pending",
          uploadedBy: a.userID as never,
          requestKey: null,
          readers: [],
          variants: [],
          createdAt: new Date(),
          uploadedAt: null,
          scannedAt: null,
        });
      });
      await attemptCleanup(stale);
      const up = await storage.createUpload({
        objectKey,
        mime: req.mime,
        sizeBytes: req.sizeBytes,
        fileId: f.id as string,
        tenantId: a.tenantID,
      });
      return {
        file: fileWire(f),
        uploadId: up.uploadId,
        partSize: up.partSize,
        parts: up.parts,
        expiresAt: new Date(Date.now() + UPLOAD_TTL_S * 1000).toISOString(),
      };
    }),
);

/**
 * Fresh part links for the caller's own upload (a match or trial video, or a skill clip) while it
 * is still `pending`; `pending: false` and no parts once it is complete or gone. Video-analysis
 * signs after its idempotency helper with this, so a replayed request never returns an expired
 * link from the cache and never mints one for a finished file (the row decides).
 */
export const resignVideoUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-uploads/resign",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    fileId: string;
  }): Promise<{
    pending: boolean;
    uploadId: string;
    partSize: number;
    parts: VideoUploadPart[];
    expiresAt: string;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          uploadedBy: a.userID as never,
          purpose: { $in: [MATCH_VIDEO_PURPOSE, SKILL_CLIP_PURPOSE] },
        }),
      );
      if (!f || f.status !== "pending")
        return {
          pending: false,
          uploadId: "",
          partSize: FAKE_PART_BYTES,
          parts: [],
          expiresAt: new Date().toISOString(),
        };
      const up = await videoStorage().createUpload({
        objectKey: f.objectKey,
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        fileId: f.id as string,
        tenantId: a.tenantID,
      });
      return {
        pending: true,
        uploadId: up.uploadId,
        partSize: up.partSize,
        parts: up.parts,
        expiresAt: new Date(Date.now() + UPLOAD_TTL_S * 1000).toISOString(),
      };
    }),
);

/**
 * Every part arrived with the declared total size: the slot becomes `stored` (never scanned or
 * downloaded: only the worker reads it, inside the private bucket). Returns its object key.
 */
export const completeVideoUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-uploads/complete",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    fileId: string;
  }): Promise<{ file: StoredFileWire; objectKey: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      const storage = videoStorage();
      return withTenant(await getOrm(), a, async (em) => {
        const f = await em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: MATCH_VIDEO_PURPOSE,
        });
        if (!f) throw coded.notFound("files_file_not_found", "file not found");
        if (f.status === "pending") {
          const size = await storage.completedSize(f.objectKey, f.sizeBytes, FAKE_PART_BYTES);
          if (size === null)
            throw coded.failedPrecondition(
              "files_video_hasnt_been_uploaded_yet",
              "The video hasn't been uploaded yet",
            );
          if (size !== f.sizeBytes)
            throw coded.invalidArgument(
              "files_uploaded_video_doesnt_match_what_was_declared",
              "The uploaded video doesn't match what was declared",
            );
          f.status = "stored";
          f.uploadedAt = new Date();
        }
        return { file: fileWire(f), objectKey: f.objectKey };
      });
    }),
);

/**
 * The 30-day raw video purge (video-analysis' retention cron, no caller): every `match_video`
 * file of one match goes, parts and rows. Bounded to the purpose, so it can remove nothing else;
 * the tenant comes from video-analysis' own rows, never from a client. With `pendingBefore`, only
 * uploads still pending (never completed) that were started before that time go: an abandoned
 * upload's parts are purged too, not kept forever.
 */
export const purgeMatchVideo = api(
  { expose: false, method: "POST", path: "/internal/files/video-uploads/purge" },
  async (req: {
    tenantId: string;
    ownerId: string;
    pendingBefore?: string;
  }): Promise<{ removed: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      checkVideoOwner(req.ownerId);
      const before = req.pendingBefore ? new Date(req.pendingBefore) : null;
      if (before && Number.isNaN(before.getTime()))
        throw coded.invalidArgument(
          "files_pendingbefore_must_be_date",
          "pendingBefore must be a date",
        );
      const parts: CleanupKey[] = [];
      const answer = await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        if (before)
          return {
            removed: await removePending(
              em,
              req.tenantId,
              req.ownerId,
              MATCH_VIDEO_PURPOSE,
              parts,
              before,
            ),
          };
        const rows = await em.find(FileRow, { ownerId: req.ownerId, purpose: MATCH_VIDEO_PURPOSE });
        await recordVideoParts(em, req.tenantId, rows, parts);
        if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
        return { removed: rows.length };
      });
      await attemptCleanup(parts);
      return answer;
    }),
);

/**
 * The local video worker's copy (runner "rfdetr", w2): the stored parts of one match's raw video
 * joined into a private temporary file on this machine, for the worker subprocess to read. Local
 * and test environments only (the fake storage); video-analysis deletes the file when the job
 * ends. Never a URL, never leaves the machine.
 */
export const stageMatchVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-uploads/stage",
  },
  async (req: { ownerId: string; fileId: string }): Promise<{ path: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      fromPublicId("videoMatch", req.ownerId);
      const env = appMeta().environment;
      if (!(env.cloud === "local" || env.type === "test"))
        throw coded.failedPrecondition(
          "files_local_video_staging_runs_on_developer_machine",
          "Local video staging runs on a developer machine only",
        );
      const storage = videoStorage();
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: MATCH_VIDEO_PURPOSE,
          status: "stored",
        }),
      );
      if (!f) throw coded.notFound("files_file_not_found", "file not found");
      const ext = f.mime === "video/quicktime" ? "mov" : "mp4";
      return { path: await storage.stageLocal(f.objectKey, f.sizeBytes, FAKE_PART_BYTES, ext) };
    }),
);
