import {
  storageRefusalBytes,
  VIDEO_MAX_UPLOAD_BYTES,
  VIDEO_UPLOAD_MIMES,
  type ErrorCode,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { assertStorageRoom } from "#lib/plan-limits";
import { fileWire, type StoredFileWire } from "../../files/actions/api.action";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import {
  cleanupRows,
  recordCleanup,
  tryRemoveObjects,
  type CleanupKey,
} from "../../files/actions/object-cleanup.action";
import { getOrm } from "../../../database/orm";
import { SKILL_CLIP_PURPOSE } from "../functions/skill-clip-purpose.function";
import {
  FAKE_PART_BYTES,
  MATCH_VIDEO_PURPOSE,
  removeFromVideoBucket,
  videoPartKeys,
  videoStorage,
  type VideoResumableSession,
  type VideoUploadPart,
} from "../services/video-storage.service";

/*
 * The `match_video` file slot (video analysis phase 5a, ADR 0041): a coach's recorded match,
 * uploaded in parts straight to private storage with single-use signed part URLs. Only the
 * video-analysis service asks for one (internal endpoints, as the coach), and it owns the slot
 * (`ownerId` = the match). The raw video is never downloadable from here — `downloadUrl` refuses
 * the purpose for everyone, its uploader too — and is purged after 30 days by its owner
 * (`removeOwnedFiles`). The worker reads it by object key inside the private bucket.
 * The storage behind it is the seam in video-storage.ts: the local fake, or a real bucket (the Doha
 * GCS bucket, or the superseded S3 one), which refuses until the video privacy assessment is
 * signed. How long the part links work comes from the storage (`createUpload` returns it), so
 * `expiresAt` is always the real expiry. The Doha bucket answers one resumable session
 * (`resumable`) instead of part links; it is passed through to the uploader and kept nowhere.
 */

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

/** A file row's storage facts, read in one transaction and used after it closes. */
export interface StoredObjectRef {
  id: string;
  objectKey: string;
  sizeBytes: number;
}

export const objectRef = (f: FileEntity): StoredObjectRef => ({
  id: f.id as string,
  objectKey: f.objectKey,
  sizeBytes: f.sizeBytes,
});

/** The owner's pending uploads of one purpose (inside `withTenant`), as plain references. */
async function findPending(
  em: EntityManager,
  ownerId: string,
  purpose: string,
  createdBefore?: Date,
): Promise<StoredObjectRef[]> {
  const rows = await em.find(FileRow, {
    ownerId,
    purpose,
    status: "pending",
    ...(createdBefore ? { createdAt: { $lt: createdBefore } } : {}),
  });
  return rows.map(objectRef);
}

/**
 * The care-files keys of a stored video's parts, as cleanup keys: the parts sit under
 * `<objectKey>/p/<n>` (the local fake, the only storage before the video DPIA, video-storage.ts).
 * A part that never arrived counts as already gone.
 */
export const videoPartCleanup = (f: { objectKey: string; sizeBytes: number }): CleanupKey[] =>
  videoPartKeys(f.objectKey, f.sizeBytes, FAKE_PART_BYTES).map((objectKey) => ({
    bucket: "care-files" as const,
    objectKey,
  }));

/**
 * Remove the stored video of some rows. Called with no transaction open (F34): a storage round
 * trip never holds a database connection and its row locks. The real bucket's copy goes first,
 * with that bucket's own part layout (`removeFromVideoBucket`, K10); a real bucket error throws,
 * so the rows stay and the next run retries. Then the local fake's parts in care-files: each
 * delete is retried and a missing part counts as removed. Returns the part keys that still
 * failed, for `dropVideoRows` to record in `object_cleanup` (C-12), so the hourly sweep retries
 * them.
 */
export async function removeVideoObjects(rows: StoredObjectRef[]): Promise<CleanupKey[]> {
  for (const f of rows) await removeFromVideoBucket(f.objectKey, f.sizeBytes);
  return tryRemoveObjects(rows.flatMap(videoPartCleanup));
}

/**
 * Delete the rows whose parts were removed and record the parts left behind (reason
 * `video_purge`) in the same transaction (inside `withTenant`), so the row and the record of its
 * leftover parts commit together (C-12, ACA-1779).
 */
export async function dropVideoRows(
  em: EntityManager,
  tenantId: string,
  rows: StoredObjectRef[],
  left: readonly CleanupKey[],
): Promise<void> {
  await recordCleanup(em, cleanupRows(tenantId, "video_purge", left));
  if (rows.length) await em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id as never) } });
}

/**
 * Remove the owner's pending uploads of one purpose, parts and rows, in three steps so no
 * storage call runs inside an open transaction (F34): read the rows, remove their parts, then
 * delete the rows, recording any part whose delete still failed for the cleanup sweep (C-12), so
 * parts are never left with nothing to find them by.
 */
export async function removePending(
  a: { tenantID: string },
  ownerId: string,
  purpose: string,
  createdBefore?: Date,
): Promise<number> {
  const orm = await getOrm();
  const rows = await withTenant(orm, a as never, (em) =>
    findPending(em, ownerId, purpose, createdBefore),
  );
  if (!rows.length) return 0;
  const left = await removeVideoObjects(rows);
  await withTenant(orm, a as never, (em) => dropVideoRows(em, a.tenantID, rows, left));
  return rows.length;
}

/**
 * Insert an owner's new pending upload row so at most one upload per owner and purpose is in
 * flight (VD-4, ACA-880). `removePending` runs first, but two requests for one key can both pass
 * it before either inserts. So the insert takes a transaction-scoped advisory lock on (academy,
 * purpose, owner) and, under it, reads any pending row a concurrent request inserted meanwhile:
 * the later request wins (asking again replaces), the earlier one's row is superseded. Its parts
 * and row go after the commit, never inside the transaction (F34); its part links are already
 * refused once the row is gone (`storeUpload` checks the row). If that storage step fails, the
 * row stays for the abandoned-upload purge.
 */
export async function insertPendingUpload(
  a: { tenantID: string },
  ownerId: string,
  purpose: string,
  build: (em: EntityManager) => Promise<FileEntity>,
): Promise<FileEntity> {
  const { f, superseded } = await withTenant(await getOrm(), a as never, async (em) => {
    await em.execute("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `files:pending-upload:${a.tenantID}:${purpose}:${ownerId}`,
    ]);
    const others = await findPending(em, ownerId, purpose);
    return { f: await build(em), superseded: others };
  });
  if (superseded.length) {
    try {
      const left = await removeVideoObjects(superseded);
      await withTenant(await getOrm(), a as never, (em) =>
        dropVideoRows(em, a.tenantID, superseded, left),
      );
    } catch {
      // The superseded row stays pending (its links already fail); the pending purge retries.
    }
  }
  return f;
}

/** The words of the two refusals of a completed upload (a match video and a skills clip differ). */
export interface CompleteUploadWords {
  notYet: { code: ErrorCode; message: string };
  mismatch: { code: ErrorCode; message: string };
}

/**
 * An upload's last step: the slot becomes `stored` once the storage holds every part at the
 * declared size. The storage check runs between two short transactions, never inside one (F34):
 * first a read of the slot, then the storage, then the status change. Shared by the match video
 * and the skills clip.
 */
export async function completeStoredUpload(
  a: { tenantID: string },
  req: { ownerId: string; fileId: string },
  purpose: string,
  words: CompleteUploadWords,
): Promise<{ file: StoredFileWire; objectKey: string }> {
  const storage = await videoStorage();
  const orm = await getOrm();
  const find = (em: EntityManager) =>
    em.findOne(FileRow, { id: req.fileId as never, ownerId: req.ownerId, purpose });
  const seen = await withTenant(orm, a as never, async (em) => {
    const f = await find(em);
    return f ? { status: f.status, objectKey: f.objectKey, sizeBytes: f.sizeBytes } : null;
  });
  if (!seen) throw coded.notFound("files_file_not_found", "file not found");
  if (seen.status === "pending") {
    const size = await storage.completedSize(
      seen.objectKey,
      seen.sizeBytes,
      storage.partSizeFor(seen.sizeBytes),
    );
    if (size === null) throw coded.failedPrecondition(words.notYet.code, words.notYet.message);
    if (size !== seen.sizeBytes)
      throw coded.invalidArgument(words.mismatch.code, words.mismatch.message);
  }
  return withTenant(orm, a as never, async (em) => {
    const f = await find(em);
    if (!f) throw coded.notFound("files_file_not_found", "file not found");
    // Still pending here means the storage just confirmed every part; a concurrent complete made
    // the same change, which is the same answer.
    if (f.status === "pending") {
      f.status = "stored";
      f.uploadedAt = new Date();
    }
    return { file: fileWire(f), objectKey: f.objectKey };
  });
}

/**
 * The part links for a pending upload whose row is already committed. When the storage fails the
 * pending row is removed again (best effort, logged) and the error goes on to the caller.
 */
export async function createLinksOrDropRow(
  a: { tenantID: string; userID?: string },
  storage: Awaited<ReturnType<typeof videoStorage>>,
  row: { id: unknown; objectKey: string; mime: string; sizeBytes: number },
  origin?: string,
) {
  try {
    return await storage.createUpload({
      objectKey: row.objectKey,
      mime: row.mime,
      sizeBytes: row.sizeBytes,
      fileId: row.id as string,
      tenantId: a.tenantID,
      ...(origin !== undefined ? { origin } : {}),
    });
  } catch (e) {
    await withTenant(await getOrm(), a as never, (em) =>
      em.nativeDelete(FileRow, { id: row.id as never, status: "pending" }),
    ).catch(() => warn("files: pending video row not removed after a storage failure"));
    throw e;
  }
}

export interface VideoUploadWire {
  file: StoredFileWire;
  uploadId: string;
  partSize: number;
  parts: VideoUploadPart[];
  /** The Doha bucket's one resumable session (no parts then); a bearer URL, never kept. */
  resumable?: VideoResumableSession;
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
    sensitive: true, // the response carries signed links to a child's match video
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
      const storage = await videoStorage();
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const id = newPublicId("file");
      const objectKey = `${fromPublicId("tenant", a.tenantID)}/video/${fromPublicId("file", id)}`;
      // A closed storage refuses here, before any row changes (an earlier pending upload stays).
      await storage.assertReady();
      // A pending upload for the same match is replaced: its uploaded parts go with its row, or
      // they would stay in the bucket with no row any purge could find (children on video). Done
      // before the new row's transaction, so no storage call runs inside it (F34).
      await removePending(a, req.ownerId, MATCH_VIDEO_PURPOSE);
      const f = await insertPendingUpload(a, req.ownerId, MATCH_VIDEO_PURPOSE, async (em) => {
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
        ...(up.resumable ? { resumable: up.resumable } : {}),
        expiresAt: new Date(Date.now() + up.ttlSeconds * 1000).toISOString(),
      };
    }),
);

/**
 * Fresh part links for the caller's own upload (a match or trial video, or a skill clip) while it
 * is still `pending`; `pending: false` and no parts once it is complete or gone. Video-analysis
 * signs after its idempotency helper with this, so a replayed request never returns an expired
 * link from the cache and never mints one for a finished file (the row decides). With the Doha
 * bucket each call starts a new resumable session (GCS can't look one up by object, and the URI
 * is kept nowhere); the uploader asks again only when its session is gone. `origin` is the
 * uploader's browser origin, which GCS binds the session's CORS answers to.
 */
export const resignVideoUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/video-uploads/resign",
    sensitive: true, // the response carries signed links to a child's match video
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    fileId: string;
    origin?: string;
  }): Promise<{
    pending: boolean;
    uploadId: string;
    partSize: number;
    parts: VideoUploadPart[];
    resumable?: VideoResumableSession;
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
        ...(req.origin !== undefined ? { origin: req.origin } : {}),
      });
      return {
        pending: true,
        uploadId: up.uploadId,
        partSize: up.partSize,
        parts: up.parts,
        ...(up.resumable ? { resumable: up.resumable } : {}),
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
      return completeStoredUpload(a, req, MATCH_VIDEO_PURPOSE, {
        notYet: {
          code: "files_video_hasnt_been_uploaded_yet",
          message: "The video hasn't been uploaded yet",
        },
        mismatch: {
          code: "files_uploaded_video_doesnt_match_what_was_declared",
          message: "The uploaded video doesn't match what was declared",
        },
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
    /**
     * Only files started before this time go, whatever their status (pending or stored): the
     * retention rule for a match that never stored its video. A younger file is never touched.
     */
    startedBefore?: string;
    /**
     * Only this file of the owner (a session's copy that lost to a coach's upload, ACA-2831): the upload stays.
     */
    fileId?: string;
  }): Promise<{ removed: number; fileIds: string[] }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      checkVideoOwner(req.ownerId);
      const before = req.pendingBefore ? new Date(req.pendingBefore) : null;
      if (before && Number.isNaN(before.getTime()))
        throw coded.invalidArgument(
          "files_pendingbefore_must_be_date",
          "pendingBefore must be a date",
        );
      const started = req.startedBefore ? new Date(req.startedBefore) : null;
      if (started && Number.isNaN(started.getTime()))
        throw coded.invalidArgument(
          "files_pendingbefore_must_be_date",
          "startedBefore must be a date",
        );
      // Three steps, so no storage call runs inside an open transaction (F34): read the rows,
      // remove their parts, then delete the rows and record any part whose delete still failed
      // for the cleanup sweep (C-12); parts are never left with nothing to find them by. If the
      // real bucket fails, the rows stay and the next run retries.
      if (req.fileId !== undefined) fromPublicId("file", req.fileId);
      const tenant = { tenantID: req.tenantId };
      const orm = await getOrm();
      const rows = await withTenant(orm, tenant, async (em) =>
        (
          await em.find(
            FileRow,
            req.fileId !== undefined
              ? { id: req.fileId, ownerId: req.ownerId, purpose: MATCH_VIDEO_PURPOSE }
              : started
                ? {
                    ownerId: req.ownerId,
                    purpose: MATCH_VIDEO_PURPOSE,
                    createdAt: { $lt: started },
                  }
                : before
                  ? {
                      ownerId: req.ownerId,
                      purpose: MATCH_VIDEO_PURPOSE,
                      status: "pending",
                      createdAt: { $lt: before },
                    }
                  : { ownerId: req.ownerId, purpose: MATCH_VIDEO_PURPOSE },
          )
        ).map(objectRef),
      );
      if (!rows.length) return { removed: 0, fileIds: [] };
      const left = await removeVideoObjects(rows);
      await withTenant(orm, tenant, (em) => dropVideoRows(em, req.tenantId, rows, left));
      return { removed: rows.length, fileIds: rows.map((f) => f.id) };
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
