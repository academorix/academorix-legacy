import { SKILL_CLIP_MAX_BYTES, storageRefusalBytes, VIDEO_UPLOAD_MIMES } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { assertStorageRoom } from "../../../../../../lib/plan-limits";
import { fileWire, type StoredFileWire } from "../../files/actions/api";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { SKILL_CLIP_PURPOSE } from "../functions/skill-clip-purpose";
import {
  completeStoredUpload,
  createLinksOrDropRow,
  dropVideoRows,
  insertPendingUpload,
  removePending,
  objectRef,
  removeVideoObjects,
} from "./video-upload";
import {
  videoStorage,
  type VideoResumableSession,
  type VideoUploadPart,
} from "../services/video-storage";

/*
 * The `skill_clip` file slot (skills challenges, AI scope wave 2; flag `video.skillsChallenges`):
 * a short phone clip (60 s at most) of one player doing a skills challenge, recorded by their
 * guardian or by an adult athlete. It reuses the match video's storage seam (video-storage.ts:
 * the local fake, single-use signed part URLs, parts under `<objectKey>/p/<n>` in the private
 * `care-files` bucket) and has the same rules: only the video-analysis service asks for one
 * (internal endpoints, as the recorder), it owns the slot (`ownerId` = the attempt), the clip is
 * never downloadable — `downloadUrl` refuses the purpose for everyone, its recorder too — and it
 * is purged after scoring by its owner (`purgeSkillClip`, the academy's retention, 30 days at most).
 */

export { SKILL_CLIP_PURPOSE };

async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

export interface SkillClipUploadWire {
  file: StoredFileWire;
  uploadId: string;
  partSize: number;
  parts: VideoUploadPart[];
  /** The Doha bucket's one resumable session (no parts then); a bearer URL, never kept. */
  resumable?: VideoResumableSession;
  expiresAt: string;
}

/** A signed multipart upload for one attempt's clip (video-analysis asks as the recorder). */
export const requestSkillClipUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/skill-clips",
    sensitive: true, // the response carries signed links to a child's clip
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    name: string;
    mime: string;
    sizeBytes: number;
  }): Promise<SkillClipUploadWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("skillAttempt", req.ownerId);
      if (!(VIDEO_UPLOAD_MIMES as readonly string[]).includes(req.mime))
        throw coded.invalidArgument("files_upload_mp4_or_mov_video", "Upload an MP4 or MOV video");
      if (!Number.isInteger(req.sizeBytes) || req.sizeBytes <= 0)
        throw coded.invalidArgument(
          "files_sizebytes_must_be_positive_whole_number",
          "sizeBytes must be a positive whole number",
        );
      if (req.sizeBytes > SKILL_CLIP_MAX_BYTES)
        throw coded.invalidArgument(
          "files_clip_is_too_large_record_up_to",
          "The clip is too large: record up to 60 seconds",
        );
      const name = (req.name ?? "").trim().slice(0, 200) || "skills clip";
      const storage = await videoStorage();
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const id = newPublicId("file");
      const objectKey = `${fromPublicId("tenant", a.tenantID)}/skills/${fromPublicId("file", id)}`;
      await storage.assertReady();
      // A pending clip for the same attempt is replaced, its uploaded parts with it; before the
      // new row's transaction, so no storage call runs inside it (F34).
      await removePending(a, req.ownerId, SKILL_CLIP_PURPOSE);
      const f = await insertPendingUpload(a, req.ownerId, SKILL_CLIP_PURPOSE, async (em) => {
        if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), req.sizeBytes);
        const row = em.create(FileRow, {
          id: id as never,
          tenantId: a.tenantID as never,
          purpose: SKILL_CLIP_PURPOSE,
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

/** Every part arrived with the declared size: the slot is `stored`. Returns its object key. */
export const completeSkillClipUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/skill-clips/complete",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    fileId: string;
  }): Promise<{ file: StoredFileWire; objectKey: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("file", req.fileId);
      return completeStoredUpload(a, req, SKILL_CLIP_PURPOSE, {
        notYet: {
          code: "files_clip_hasnt_been_uploaded_yet",
          message: "The clip hasn't been uploaded yet",
        },
        mismatch: {
          code: "files_uploaded_clip_doesnt_match_what_was_declared",
          message: "The uploaded clip doesn't match what was declared",
        },
      });
    }),
);

/**
 * Remove one attempt's raw clip, parts and rows (video-analysis' retention cron, a deleted
 * attempt or a consent withdrawal; no caller). Bounded to the purpose; the tenant comes from
 * video-analysis' own rows, never from a client.
 */
export const purgeSkillClip = api(
  { expose: false, method: "POST", path: "/internal/files/skill-clips/purge" },
  async (req: { tenantId: string; ownerId: string }): Promise<{ removed: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("skillAttempt", req.ownerId);
      // Read the rows, remove their parts, then delete the rows: no storage call inside an open
      // transaction (F34). A part whose delete still fails is recorded for the cleanup sweep in
      // the transaction that drops the rows (C-12).
      const orm = await getOrm();
      const tenant = { tenantID: req.tenantId };
      const rows = await withTenant(orm, tenant, async (em) =>
        (await em.find(FileRow, { ownerId: req.ownerId, purpose: SKILL_CLIP_PURPOSE })).map(
          objectRef,
        ),
      );
      if (!rows.length) return { removed: 0 };
      const left = await removeVideoObjects(rows);
      await withTenant(orm, tenant, (em) => dropVideoRows(em, req.tenantId, rows, left));
      return { removed: rows.length };
    }),
);
