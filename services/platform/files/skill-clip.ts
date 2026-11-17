import { SKILL_CLIP_MAX_BYTES, storageRefusalBytes, VIDEO_UPLOAD_MIMES } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { assertStorageRoom } from "../../lib/plan-limits";
import { fileWire, type StoredFileWire } from "./api";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import { removePending } from "./video-upload";
import { videoDeletionStorage, videoStorage, type VideoUploadPart } from "./video-storage";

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
  expiresAt: string;
}

/** A signed multipart upload for one attempt's clip (video-analysis asks as the recorder). */
export const requestSkillClipUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/skill-clips",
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
      const { f, up } = await withTenant(await getOrm(), a, async (em) => {
        // A pending clip for the same attempt is replaced, its uploaded parts with it.
        await removePending(em, req.ownerId, SKILL_CLIP_PURPOSE);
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
        // Inside the transaction: a refusing storage rolls the pending row back with it.
        const links = await storage.createUpload({
          objectKey,
          mime: req.mime,
          sizeBytes: req.sizeBytes,
          fileId: id,
          tenantId: a.tenantID,
        });
        return { f: row, up: links };
      });
      return {
        file: fileWire(f),
        uploadId: up.uploadId,
        partSize: up.partSize,
        parts: up.parts,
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
      const storage = await videoStorage();
      return withTenant(await getOrm(), a, async (em) => {
        const f = await em.findOne(FileRow, {
          id: req.fileId as never,
          ownerId: req.ownerId,
          purpose: SKILL_CLIP_PURPOSE,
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
              "files_clip_hasnt_been_uploaded_yet",
              "The clip hasn't been uploaded yet",
            );
          if (size !== f.sizeBytes)
            throw coded.invalidArgument(
              "files_uploaded_clip_doesnt_match_what_was_declared",
              "The uploaded clip doesn't match what was declared",
            );
          f.status = "stored";
          f.uploadedAt = new Date();
        }
        return { file: fileWire(f), objectKey: f.objectKey };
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
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(FileRow, { ownerId: req.ownerId, purpose: SKILL_CLIP_PURPOSE });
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
