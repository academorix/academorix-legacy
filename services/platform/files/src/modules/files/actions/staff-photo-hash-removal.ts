/**
 * @file staff-photo-hash-removal.ts
 * @description Staff photo hashes follow the person (ACA-683 promotion #8d, d5), the I/O part:
 * the internal `removeStaffPhotoHashes` endpoint tenancy calls when a person's photos are purged
 * (30 days after leaving, a late return, the account erasure), the link from a hash row to its
 * staff record (migration 17), and the never-attached cleanup run by the backfill cron. The
 * order and the counts are pure in `staff-photo-hash-retention.ts`.
 *
 * Purpose: a staff photo hash can single out one person's photo, so it is personal data; it is
 * deleted with the person, never kept until the academy is erased.
 * Boundary: files' own Postgres (`staff_photo_hashes`, `files`), always under the academy's RLS
 * context (`withTenant`); the only read across academies is the list of academy ids that have
 * unlinked rows. No pixel hash, byte hash, name or copy id leaves this file (audits carry counts).
 * Runtime: Encore (files service).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d5 brief, 1 Dec; DPIA draft
 * `dpia-staff-photo-hashes` section 3; ACA-2995 (held copies stay until the owner and DPO decide).
 */

import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { errorClass } from "../services/bucket.service";
import { STAFF_PHOTO_PURPOSE } from "./notice-hold";
import { getOrm } from "../../../database/orm";
import { pgArrayLiteral } from "../functions/pg-array-literal.function";
import {
  orphanFiles,
  ORPHAN_HASH_DAYS,
  REMOVE_MAX_STAFF,
  removeStaffPhotoHashRows,
  type CopyRef,
  type HashRetentionStore,
  type HashRowRef,
  type StaffHashRemoval,
} from "./staff-photo-hash-retention";

const TABLE = "staff_photo_hashes";
const SYSTEM = "Staff photo hashes";
/** The cron the never-attached cleanup runs in (the audit's consistency-check id). */
const CLEANUP_CHECK = "files-staff-photo-hash-backfill";
/** Unlinked rows read per academy per run at most. */
const CLEANUP_LIMIT = 1000;

/** No file row with this id (a row `removing` still counts as there: not gone yet). */
const FILE_GONE = `NOT EXISTS (SELECT 1 FROM files f WHERE f.id = h.file_id AND f.tenant_id = h.tenant_id)`;

/** The staff record uuid a file's `owner_id` names, or null when it is no staff record. */
export const staffUuidOfOwner = (ownerId: string | null | undefined): string | null =>
  ownerId ? tryFromPublicId("staff", ownerId) : null;

/** `staff_photo_hashes` under one academy's RLS context, as `removeStaffPhotoHashRows` needs it. */
export const sqlHashStore: HashRetentionStore = {
  async goneRowsOf(tenantId, staffIds) {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<{ file_id: string; staff_id: string; byte_sha256: string }[]>(
        `SELECT h.file_id::text AS file_id, h.staff_id::text AS staff_id, h.byte_sha256
           FROM ${TABLE} h
          WHERE h.staff_id = ANY(?::uuid[]) AND ${FILE_GONE}`,
        // One array literal per list (a JS array would be spread into `?, ?`: pg-array-literal.ts).
        [pgArrayLiteral(staffIds)],
      ),
    );
    return rows.map((r): HashRowRef => ({
      fileId: r.file_id,
      staffId: r.staff_id,
      byteSha256: r.byte_sha256,
    }));
  },
  async copiesOf(tenantId, fileIds, shas) {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<
        {
          id: string;
          purpose: string;
          held: boolean;
          hidden: boolean;
          staff_photo_source_id: string | null;
          sha256: string | null;
        }[]
      >(
        // Library copies only (a chain or a recorded source): read, never written (ACA-2995).
        `SELECT f.id::text AS id, f.purpose, (f.notice_held_at IS NOT NULL) AS held,
                (f.hidden_at IS NOT NULL) AS hidden,
                f.staff_photo_source_id::text AS staff_photo_source_id, f.sha256
           FROM files f
          WHERE f.staff_photo_source_id = ANY(?::uuid[])
             OR (f.media_source_id IS NOT NULL AND f.sha256 = ANY(?::text[]))`,
        [pgArrayLiteral(fileIds), pgArrayLiteral(shas)],
      ),
    );
    return rows.map((r): CopyRef => ({
      id: r.id,
      purpose: r.purpose,
      held: r.held === true,
      hidden: r.hidden === true,
      staffPhotoSourceId: r.staff_photo_source_id,
      sha256: r.sha256,
    }));
  },
  async deleteRows(tenantId, staffIds, fileIds) {
    const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<{ staff_id: string; file_id: string }[]>(
        `DELETE FROM ${TABLE} h
          WHERE h.staff_id = ANY(?::uuid[]) AND h.file_id = ANY(?::uuid[]) AND ${FILE_GONE}
         RETURNING h.staff_id::text AS staff_id, h.file_id::text AS file_id`,
        [pgArrayLiteral(staffIds), pgArrayLiteral(fileIds)],
      ),
    );
    return rows.map((r) => ({ staffId: r.staff_id, fileId: r.file_id }));
  },
  async audit(tenantId, r: StaffHashRemoval, dedupeKey) {
    await recordSystemAudit(tenantId, SYSTEM, {
      action: "file.staff_photo_hashes_removed",
      scopePath: "",
      // The staff record and counts only: never a copy's id, a hash, a file name or a name.
      target: { type: "staff", id: toPublicId("staff", r.staffId), label: null },
      changes: [
        { field: "hashRows", after: r.hashRows, class: "internal" },
        { field: "photos", after: r.photos, class: "internal" },
        { field: "heldCopiesKept", after: r.heldCopiesKept, class: "internal" },
        { field: "unheldCopies", after: r.unheldCopies, class: "internal" },
      ],
      dedupeKey,
    });
  },
};

/**
 * Internal: delete these staff records' photo hashes (tenant from AuthData). Tenancy calls it from
 * its purge `finish()` once the files service confirmed the photo files gone: the 30-day leaver
 * purge, a late return (`clearIfDue`) and the account erasure. Only rows whose file row is gone
 * are touched (a live photo's rows stay); the person's library copies are found first and kept
 * as they are (held copies stay held; nothing new is recorded about them); each person's
 * removal is audited with counts only. Idempotent and safe to retry; runs with the flag off.
 */
export const removeStaffPhotoHashes = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/staff-photo-hashes/remove",
    tags: ["writes-as-caller"],
  },
  async (req: { staffIds: string[] }): Promise<{ removed: number }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.staffIds.length > REMOVE_MAX_STAFF)
        throw coded.invalidArgument(
          "files_invalid_argument",
          "Too many staff records in one request",
        );
      const staffUuids = req.staffIds.map((id) => fromPublicId("staff", id));
      const r = await removeStaffPhotoHashRows(sqlHashStore, a.tenantID, staffUuids);
      return { removed: r.removed };
    }),
);

/**
 * Link these files' hash rows to the staff record that owns them (rows already linked are kept).
 * Ids only; a file whose owner is no staff record is skipped. Runs in `em` when given.
 */
export async function linkStaffPhotoHashRows(
  tenantId: string,
  links: readonly { fileId: string; ownerId: string | null }[],
  em?: EntityManager,
): Promise<number> {
  const pairs = links.flatMap((l) => {
    const staff = staffUuidOfOwner(l.ownerId);
    // A public file id (attach) or the uuid a row already carries (the cleanup's read).
    return staff ? [[tryFromPublicId("file", l.fileId) ?? l.fileId, staff] as const] : [];
  });
  if (pairs.length === 0) return 0;
  const run = async (m: EntityManager) => {
    let n = 0;
    for (const [file, staff] of pairs) {
      const done = await m.execute<{ file_id: string }[]>(
        `UPDATE ${TABLE} SET staff_id = ?::uuid
          WHERE file_id = ?::uuid AND staff_id IS NULL RETURNING file_id::text AS file_id`,
        [staff, file],
      );
      n += done.length;
    }
    return n;
  };
  return em ? run(em) : withTenant(await getOrm(), { tenantID: tenantId }, run);
}

/** The academies with unlinked hash rows (ids only, read across academies). */
async function unlinkedTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id FROM ${TABLE} WHERE staff_id IS NULL`,
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One academy's unlinked rows: link the ones whose staff photo file is attached (only when
 * `linkOn`, the flag read on for this academy), and delete those whose file is gone and that are
 * at least `ORPHAN_HASH_DAYS` old (uploads never attached: no person can be linked to them).
 * The delete runs whatever the flag says. Audited once, counts only.
 */
export async function cleanTenantStaffPhotoHashes(
  tenantId: string,
  linkOn: boolean,
  now = new Date(),
): Promise<{ linked: number; removed: number }> {
  const orm = await getOrm();
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<
      { file_id: string; owner_id: string | null; live: boolean; recorded_at: Date | string }[]
    >(
      `SELECT h.file_id::text AS file_id, MIN(f.owner_id) AS owner_id,
              BOOL_OR(f.id IS NOT NULL) AS live, MIN(h.recorded_at) AS recorded_at
         FROM ${TABLE} h
         LEFT JOIN files f
           ON f.id = h.file_id AND f.tenant_id = h.tenant_id AND f.purpose = '${STAFF_PHOTO_PURPOSE}'
        WHERE h.staff_id IS NULL
        GROUP BY h.file_id
        LIMIT ?`,
      [CLEANUP_LIMIT],
    ),
  );
  const linked = linkOn
    ? await linkStaffPhotoHashRows(
        tenantId,
        rows
          .filter((r) => r.live && r.owner_id)
          .map((r) => ({ fileId: r.file_id, ownerId: r.owner_id })),
      )
    : 0;
  const gone = orphanFiles(
    rows.map((r) => ({
      fileId: r.file_id,
      live: r.live === true,
      recordedAt: new Date(r.recorded_at),
    })),
    now,
  );
  if (gone.length === 0) return { linked, removed: 0 };
  const cutoff = new Date(now.getTime() - ORPHAN_HASH_DAYS * 86_400_000).toISOString();
  // A row is deleted only if it is still unlinked, its file still gone and it is old enough.
  await recordSystemAudit(tenantId, SYSTEM, {
    action: "file.staff_photo_hash_orphans_removed",
    scopePath: "",
    target: { type: "consistency_check", id: CLEANUP_CHECK, label: null },
    changes: [{ field: "photos", after: gone.length, class: "internal" }],
    dedupeKey: `file.staff_photo_hash_orphans_removed:${tenantId}:${cutoff.slice(0, 13)}:${gone.length}`,
  });
  const removed = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ file_id: string }[]>(
      `DELETE FROM ${TABLE} h
        WHERE h.file_id = ANY(?::uuid[]) AND h.staff_id IS NULL
          AND h.recorded_at <= ?::timestamptz AND ${FILE_GONE}
       RETURNING h.file_id::text AS file_id`,
      [pgArrayLiteral(gone), cutoff],
    ),
  );
  return { linked, removed: removed.length };
}

/**
 * The cleanup over every academy with unlinked rows (inside the backfill cron). `linkOn` reads the
 * flag for an academy (linking is recording: only with it on); the deletion of never-attached
 * rows runs with the flag off too.
 */
export async function cleanStaffPhotoHashes(
  linkOn: (tenantId: string) => Promise<boolean>,
  now = new Date(),
): Promise<{ tenants: number; linked: number; removed: number }> {
  const out = { tenants: 0, linked: 0, removed: 0 };
  for (const tenantId of await unlinkedTenants()) {
    try {
      const r = await cleanTenantStaffPhotoHashes(tenantId, await linkOn(tenantId), now);
      out.tenants += 1;
      out.linked += r.linked;
      out.removed += r.removed;
    } catch (e) {
      warn("files: a staff photo hash cleanup failed for an academy", {
        tenant: tenantId,
        error: errorClass(e),
      });
    }
  }
  return out;
}
