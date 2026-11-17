import {
  storageRefusalBytes,
  VIDEO_MAX_UPLOAD_BYTES,
  VIDEO_UPLOAD_MIMES,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { assertStorageRoom } from "../../lib/plan-limits";
import { fileWire, type StoredFileWire } from "./api";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import {
  FAKE_PART_BYTES,
  MATCH_VIDEO_PURPOSE,
  videoDeletionStorage,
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
 * The storage behind it is the seam in video-storage.ts: the local fake, or the real S3 bucket,
 * which refuses until the video privacy assessment is signed. How long the part links work comes
 * from the storage (`createUpload` returns it), so `expiresAt` is always the real expiry.
 */

/** The largest value `files.size_bytes` (a 32-bit integer) holds. */
export const FILES_SIZE_COLUMN_MAX = 2_147_483_647;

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
 * Remove the owner's pending uploads of one purpose, parts and rows (inside `withTenant`). Parts
 * already uploaded are removed from storage before the row goes; a missing part is ignored.
 */
export async function removePending(
  em: EntityManager,
  ownerId: string,
  purpose: string,
  createdBefore?: Date,
): Promise<number> {
  const rows = await em.find(FileRow, {
    ownerId,
    purpose,
    status: "pending",
    ...(createdBefore ? { createdAt: { $lt: createdBefore } } : {}),
  });
  if (rows.length) {
    const storage = await videoDeletionStorage();
    for (const f of rows)
      await storage.remove(f.objectKey, f.sizeBytes, storage.partSizeFor(f.sizeBytes));
  }
  if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
  return rows.length;
}

/**
 * The part links for a pending upload whose row is already committed. When the storage fails the
 * pending row is removed again (best effort, logged) and the error goes on to the caller.
 */
export async function createLinksOrDropRow(
  a: { tenantID: string; userID?: string },
  storage: Awaited<ReturnType<typeof videoStorage>>,
  row: { id: unknown; objectKey: string; mime: string; sizeBytes: number },
) {
  try {
    return await storage.createUpload({
      objectKey: row.objectKey,
      mime: row.mime,
      sizeBytes: row.sizeBytes,
      fileId: row.id as string,
      tenantId: a.tenantID,
    });
  } catch (e) {
    await withTenant(await getOrm(), a as never, (em) =>
      em.nativeDelete(FileRow, { id: row.id as never, status: "pending" }),
    ).catch(() => warn("files: pending video row not removed after a storage failure"));
    throw e;
  }
}

/**
 * A replaced pending upload, in two steps so no storage call runs inside the request's open
 * transaction: first the parts of the owner's pending uploads of one purpose go (their own short
 * read, then the storage; a missing part is ignored), then, inside the new row's transaction,
 * `dropPendingRows` removes the rows. If anything fails between the two, the rows stay and the next
 * request replaces them; parts are never left with no row to find them by.
 */
export async function removePendingObjects(
  a: { tenantID: string },
  ownerId: string,
  purpose: string,
): Promise<void> {
  const rows = await withTenant(await getOrm(), a as never, (em) =>
    em.find(FileRow, { ownerId, purpose, status: "pending" }),
  );
  if (!rows.length) return;
  const storage = await videoDeletionStorage();
  for (const f of rows)
    await storage.remove(f.objectKey, f.sizeBytes, storage.partSizeFor(f.sizeBytes));
}

/** Inside `withTenant`: the owner's pending rows of one purpose go (their parts went before). */
export async function dropPendingRows(
  em: EntityManager,
  ownerId: string,
  purpose: string,
): Promise<void> {
  await em.nativeDelete(FileRow, { ownerId, purpose, status: "pending" });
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
      // `files.size_bytes` is a 32-bit column: a bigger video would fail inside the database.
      // Refused plainly until the column is widened (HIGH RISK migration, the lead's word).
      if (req.sizeBytes > FILES_SIZE_COLUMN_MAX)
        throw coded.invalidArgument(
          "files_video_is_larger_than_8_gb",
          "Videos larger than 2 GB can't be uploaded yet",
        );
      const name = (req.name ?? "").trim().slice(0, 200) || "match video";
      const storage = await videoStorage();
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const id = newPublicId("file");
      const objectKey = `${fromPublicId("tenant", a.tenantID)}/video/${fromPublicId("file", id)}`;
      // A closed storage refuses here, before any row changes (an earlier pending upload stays).
      await storage.assertReady();
      // A pending upload for the same match is replaced: its uploaded parts go first (outside any
      // transaction), then its row with the new one, or the parts would stay in the bucket with no
      // row any purge could find (children on video).
      await removePendingObjects(a, req.ownerId, MATCH_VIDEO_PURPOSE);
      const f = await withTenant(await getOrm(), a, async (em) => {
        await dropPendingRows(em, req.ownerId, MATCH_VIDEO_PURPOSE);
        if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), req.sizeBytes);
        const row = em.create(FileRow, {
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
        return row;
      });
      // The storage's own calls (S3 round trips) run after the row is committed, never inside the
      // transaction; if they fail the pending row is taken out again (nothing dangles).
      const up = await createLinksOrDropRow(a, storage, f);
      return {
        file: fileWire(f),
        uploadId: up.uploadId,
        partSize: up.partSize,
        parts: up.parts,
        expiresAt: new Date(Date.now() + up.ttlSeconds * 1000).toISOString(),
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
          // Nothing to upload: a placeholder, whichever storage is in use.
          partSize: FAKE_PART_BYTES,
          parts: [],
          expiresAt: new Date().toISOString(),
        };
      const up = await (
        await videoStorage()
      ).createUpload({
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
        expiresAt: new Date(Date.now() + up.ttlSeconds * 1000).toISOString(),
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
      const storage = await videoStorage();
      return withTenant(await getOrm(), a, async (em) => {
        const f = await em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: MATCH_VIDEO_PURPOSE,
        });
        if (!f) throw coded.notFound("files_file_not_found", "file not found");
        if (f.status === "pending") {
          const size = await storage.completedSize(
            f.objectKey,
            f.sizeBytes,
            storage.partSizeFor(f.sizeBytes),
          );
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
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        if (before)
          return { removed: await removePending(em, req.ownerId, MATCH_VIDEO_PURPOSE, before) };
        const rows = await em.find(FileRow, { ownerId: req.ownerId, purpose: MATCH_VIDEO_PURPOSE });
        if (rows.length) {
          const storage = await videoDeletionStorage();
          for (const f of rows)
            await storage.remove(f.objectKey, f.sizeBytes, storage.partSizeFor(f.sizeBytes));
        }
        if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } });
        return { removed: rows.length };
      });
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
      const storage = await videoStorage();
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
      return {
        path: await storage.stageLocal(
          f.objectKey,
          f.sizeBytes,
          storage.partSizeFor(f.sizeBytes),
          ext,
        ),
      };
    }),
);
