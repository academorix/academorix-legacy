import { storageRefusalBytes } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { assertStorageRoom } from "#lib/plan-limits";
import { removeStrictFile } from "./api.action";
import { recordAudit } from "../functions/audit-publish.function";
import { isObjectNotFound } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { fileUploaded, type FileUploadedV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { enqueueScan, SCANNING_UNAVAILABLE_MESSAGE, scanAvailable } from "./scan.action";
import { ORIGINAL } from "./staff-photo-hash";
import { noteStaffPhotoHash } from "./staff-photo-hashes";
import { REMOVING_STATUS } from "../services/storage-retry.service";

/*
 * A staff member's own official photo, reused in another of their academies (ACA-1473, CTO ruling).
 * Tenancy calls this as the person, in the academy the photo goes TO (B), only after its own checks:
 * the person started it themselves, on My profile, with the consent text naming both academies; the
 * source is their own APPROVED photo of their own staff record in academy A, one of their own
 * memberships. Nobody else can start it (tenancy has no endpoint that takes another person).
 *
 * The copy is a fresh file in B: its own object, row and owner-to-be, uploaded by the person, and it
 * takes B's scan queue like any upload (a verdict is never carried across academies). A is never
 * written to and never told; nothing links the two files afterwards (no source id on the row, in the
 * audit or in any event), so erasing either leaves the other as it is.
 *
 * A copy that fails part-way leaves nothing in B: a failed row write removes the object, a failed
 * event or audit removes the row and the object (`discardCopy`), and tenancy removes a finished
 * copy again with `discardStaffPhotoCopy` when its own consent, audit or submit step fails
 * (CTO ruling 28 Nov).
 */

const PURPOSE = "staff_official_photo";
const MAX_BYTES = 10 * 1024 * 1024;

const requestKeyOf = (idempotencyKey: string) => `staff-photo-copy:${idempotencyKey}`;

/** Bytes the academy keeps (the same sum as `api.ts`, inside `withTenant`). */
async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND purpose <> 'export'
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

/**
 * `POST /internal/files/staff-photo-copy` — copy the approved staff photo `sourceFileId` (owned by
 * the staff record `sourceOwnerId` in `sourceTenantId`) into the caller's academy as a new
 * `staff_official_photo` upload of the caller's, unattached and scanning. Idempotent on the caller
 * and `idempotencyKey`: a retry answers the same new file. `not_found` (`files_file_not_found`)
 * for anything that is not a clean staff photo of that record there, its stored object included
 * (no existence leak); the same academy is refused.
 */
export const copyStaffPhoto = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/staff-photo-copy",
    tags: ["writes-as-caller"],
  },
  async (req: {
    idempotencyKey: string;
    sourceTenantId: string;
    sourceOwnerId: string;
    sourceFileId: string;
  }): Promise<{ fileId: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("tenant", req.sourceTenantId);
      fromPublicId("file", req.sourceFileId);
      if (req.sourceTenantId === a.tenantID)
        throw coded.invalidArgument(
          "files_staff_photo_copy_same_academy",
          "The photo is already in this academy",
        );
      if (!scanAvailable())
        throw coded.failedPrecondition("files_scanning_unavailable", SCANNING_UNAVAILABLE_MESSAGE);
      const orm = await getOrm();
      const requestKey = requestKeyOf(req.idempotencyKey);
      const prior = await withTenant(orm, a, (em) =>
        em.findOne(FileRow, { uploadedBy: a.userID as never, requestKey, purpose: PURPOSE }),
      );
      if (prior) return { fileId: prior.id as string };
      const src = await withTenant(orm, { tenantID: req.sourceTenantId }, (em) =>
        em.findOne(FileRow, {
          id: req.sourceFileId as never,
          ownerId: req.sourceOwnerId,
          purpose: PURPOSE,
          status: "clean",
        }),
      );
      if (!src || !src.mime.startsWith("image/"))
        throw coded.notFound("files_file_not_found", "file not found");
      // A row whose object is gone is the same `not_found`, never `internal`.
      const bytes = await careFiles.download(src.objectKey).catch((e: unknown) => {
        if (isObjectNotFound(e)) throw coded.notFound("files_file_not_found", "file not found");
        throw e;
      });
      if (bytes.length === 0 || bytes.length > MAX_BYTES)
        throw coded.notFound("files_file_not_found", "file not found");
      const id = newPublicId("file");
      const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", id)}`;
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      await careFiles.upload(key, bytes, { contentType: src.mime });
      const now = new Date();
      const event: FileUploadedV1 = {
        version: 1,
        dedupeKey: `file-uploaded:${id}`,
        tenantId: a.tenantID,
        fileId: id,
        purpose: PURPOSE,
        ownerId: null,
        mime: src.mime,
        sizeBytes: bytes.length,
        occurredAt: now.toISOString(),
      };
      await withTenant(orm, a, async (em) => {
        if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), bytes.length);
        em.create(FileRow, {
          id: id as never,
          tenantId: a.tenantID as never,
          purpose: PURPOSE,
          ownerId: null,
          // A neutral name: the source file's name would carry nothing B needs.
          name: "official-photo",
          mime: src.mime,
          sizeBytes: bytes.length,
          sha256: null,
          objectKey: key,
          // B's own verdict: a scan is never carried across academies.
          status: "scanning",
          uploadedBy: a.userID as never,
          requestKey,
          readers: [],
          variants: [],
          createdAt: now,
          uploadedAt: now,
          scannedAt: null,
        });
        await enqueueScan(a.tenantID, id, key, em);
      }).catch(async (e: unknown) => {
        await careFiles.remove(key).catch(() => undefined);
        throw e;
      });
      try {
        await fileUploaded.publish(event);
        await recordAudit(a, a.tenantID, {
          action: "file.uploaded",
          scopePath: a.grantedPaths[0] ?? "",
          target: { type: "file", id, label: PURPOSE },
          // No source id: nothing links the two copies (ACA-1473).
          changes: [
            { field: "mime", after: src.mime, class: "internal" },
            { field: "sizeBytes", after: bytes.length, class: "internal" },
            { field: "copiedFromOwnAcademy", after: true, class: "public" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
      } catch (e) {
        // The copy is not kept without its record: the row and the object go again.
        await discardCopy(a, requestKey).catch(() => undefined);
        throw e;
      }
      // ACA-683 #8d: the copy is a staff photo of this academy: its content hash is kept here (flag
      // on only, #8d d4: off, nothing is decoded or written).
      await noteStaffPhotoHash(a.tenantID, id, ORIGINAL, bytes, src.mime);
      return { fileId: id };
    }),
);

/**
 * `POST /internal/files/staff-photo-copy/discard` — remove the caller's copy made by
 * `copyStaffPhoto` with `idempotencyKey` (its object, every width, its scan entry and its row).
 * Tenancy calls it as the person when its own step after the copy failed (the consent, the audit
 * or the submit), so a failed reuse leaves nothing in B. Only the caller's own copy of that request
 * is reachable; none is `{ removed: 0 }`. A bucket delete that still fails throws and the row stays
 * `removing` (never served), for a retry.
 */
export const discardStaffPhotoCopy = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/staff-photo-copy/discard",
    tags: ["writes-as-caller"],
  },
  async (req: { idempotencyKey: string }): Promise<{ removed: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return { removed: await discardCopy(a, requestKeyOf(req.idempotencyKey)) };
    }),
);

/**
 * The caller's copy for `requestKey`, removed the way `removeOwnedFiles` removes a strict purpose
 * (F34, no storage call inside a transaction): mark it `removing`, delete the objects, drop the row.
 */
async function discardCopy(
  a: ReturnType<typeof tenantCaller>,
  requestKey: string,
): Promise<number> {
  const orm = await getOrm();
  const rows = await withTenant(orm, a, async (em) => {
    const found = await em.find(FileRow, {
      uploadedBy: a.userID as never,
      requestKey,
      purpose: PURPOSE,
    });
    if (found.length)
      await em.nativeUpdate(
        FileRow,
        { id: { $in: found.map((f) => f.id) } },
        { status: REMOVING_STATUS },
      );
    return found;
  });
  if (!rows.length) return 0;
  for (const f of rows) await removeStrictFile(f);
  await withTenant(orm, a, (em) =>
    em.nativeDelete(FileRow, { id: { $in: rows.map((f) => f.id) } }),
  );
  return rows.length;
}
