import { RECORDING_MAX_BYTES, storageRefusalBytes } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { assertStorageRoom } from "../../../../../service-kit/plan-limits";
import { fileWire, type StoredFileWire } from "./api.action";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { VENUE_RECORDING_MIME, VENUE_RECORDING_PURPOSE } from "./venue-recording-purpose";
import {
  completeStoredUpload,
  createLinksOrDropRow,
  dropVideoRows,
  insertPendingUpload,
  objectRef,
  removePending,
  removeVideoObjects,
} from "../../video/actions/video-upload.action";
import {
  FAKE_PART_BYTES,
  videoStorage,
  type VideoResumableSession,
  type VideoUploadPart,
} from "../../video/services/video-storage.service";

/*
 * The `venue_recording` file slot (the venue recorder, ACA-2832; DPIA addendum 2026-11-29): one recording file a
 * venue recorder made of a booked session with recording on, after the server armed it through the consent gate and
 * decided the file again. It reuses the match video's storage seam (video-storage.ts: the local fake, or the Doha
 * bucket, which refuses until the video privacy assessment is signed) and its rules: only facilities asks for one
 * (internal endpoints, as the person who paired the recorder: a server-built caller, the tenant from facilities' own
 * rows), facilities owns the slot (`ownerId` = the recording, `vcr_`), the file is never downloadable — `downloadUrl`
 * and `ownedFileUrl` refuse the purpose for everyone — and it is purged after 30 days (`purgeVenueRecording`).
 * The box uploads the parts itself, over outbound HTTPS: the links are the only way in.
 */

export { VENUE_RECORDING_PURPOSE };

async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

export interface RecordingUploadWire {
  file: StoredFileWire;
  uploadId: string;
  partSize: number;
  parts: VideoUploadPart[];
  /** The Doha bucket's one resumable session (no parts then); a bearer URL, never kept. */
  resumable?: VideoResumableSession;
  expiresAt: string;
}

/** A signed multipart upload for one recording file (facilities asks, as the person who paired the recorder). */
export const requestRecordingUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/recording-uploads",
    sensitive: true, // the response carries signed links to a recording of children
    tags: ["writes-as-caller"],
  },
  async (req: { ownerId: string; sizeBytes: number }): Promise<RecordingUploadWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("cameraRecording", req.ownerId);
      if (!Number.isInteger(req.sizeBytes) || req.sizeBytes <= 0)
        throw coded.invalidArgument(
          "files_sizebytes_must_be_positive_whole_number",
          "sizeBytes must be a positive whole number",
        );
      if (req.sizeBytes > RECORDING_MAX_BYTES)
        throw coded.invalidArgument(
          "files_recording_is_too_large",
          "The recording is larger than a recording file may be",
        );
      const storage = await videoStorage();
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const id = newPublicId("file");
      const objectKey = `${fromPublicId("tenant", a.tenantID)}/video/${fromPublicId("file", id)}`;
      // A closed storage refuses here, before any row changes.
      await storage.assertReady();
      // A pending upload for the same recording is replaced, its parts with it; before the new row's
      // transaction, so no storage call runs inside it (F34).
      await removePending(a, req.ownerId, VENUE_RECORDING_PURPOSE);
      const f = await insertPendingUpload(a, req.ownerId, VENUE_RECORDING_PURPOSE, async (em) => {
        if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), req.sizeBytes);
        return em.create(FileRow, {
          id,
          tenantId: a.tenantID,
          purpose: VENUE_RECORDING_PURPOSE,
          ownerId: req.ownerId,
          name: "venue recording",
          mime: VENUE_RECORDING_MIME,
          sizeBytes: req.sizeBytes,
          sha256: null,
          objectKey,
          status: "pending",
          uploadedBy: a.userID,
          requestKey: null,
          readers: [],
          variants: [],
          createdAt: new Date(),
          uploadedAt: null,
          scannedAt: null,
        });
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

/**
 * Fresh links for a recording upload that is still `pending` (the box lost its links, or they ran out);
 * `pending: false` and no parts once it is complete or gone.
 */
export const resignRecordingUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/recording-uploads/resign",
    sensitive: true, // the response carries signed links to a recording of children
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
    resumable?: VideoResumableSession;
    expiresAt: string;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("cameraRecording", req.ownerId);
      fromPublicId("file", req.fileId);
      const f = await withTenant(await getOrm(), a, (em) =>
        em.findOne(FileRow, {
          id: req.fileId,
          ownerId: req.ownerId,
          purpose: VENUE_RECORDING_PURPOSE,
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
      const up = await (
        await videoStorage()
      ).createUpload({
        objectKey: f.objectKey,
        mime: f.mime,
        sizeBytes: f.sizeBytes,
        fileId: f.id,
        tenantId: a.tenantID,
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

/** Every part arrived with the declared size: the slot is `stored` (never scanned or downloaded). */
export const completeRecordingUpload = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/recording-uploads/complete",
    tags: ["writes-as-caller"],
  },
  async (req: { ownerId: string; fileId: string }): Promise<{ file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("cameraRecording", req.ownerId);
      fromPublicId("file", req.fileId);
      const done = await completeStoredUpload(a, req, VENUE_RECORDING_PURPOSE, {
        notYet: {
          code: "files_recording_not_uploaded_yet",
          message: "The recording hasn't been uploaded yet",
        },
        mismatch: {
          code: "files_recording_doesnt_match_declared",
          message: "The uploaded recording doesn't match what was declared",
        },
      });
      return { file: done.file };
    }),
);

/**
 * Remove one recording's file, parts and rows (facilities' 30-day retention cron, an unpaired recorder's discarded
 * upload, or the academy's erasure; no caller). Bounded to the purpose; the tenant comes from facilities' own rows,
 * never from a client.
 */
export const purgeVenueRecording = api(
  { expose: false, method: "POST", path: "/internal/files/recording-uploads/purge" },
  async (req: { tenantId: string; ownerId: string }): Promise<{ removed: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("cameraRecording", req.ownerId);
      // Read the rows, remove their parts, then delete the rows: no storage call inside an open transaction (F34). A
      // part whose delete still fails is recorded for the cleanup sweep in the transaction that drops the rows (C-12).
      const orm = await getOrm();
      const tenant = { tenantID: req.tenantId };
      const rows = await withTenant(orm, tenant, async (em) =>
        (await em.find(FileRow, { ownerId: req.ownerId, purpose: VENUE_RECORDING_PURPOSE })).map(
          objectRef,
        ),
      );
      if (!rows.length) return { removed: 0 };
      const left = await removeVideoObjects(rows);
      await withTenant(orm, tenant, (em) => dropVideoRows(em, req.tenantId, rows, left));
      return { removed: rows.length };
    }),
);
