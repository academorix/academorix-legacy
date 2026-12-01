/**
 * @file staff-photo-hash-retention.ts
 * @description Staff photo hashes follow the person (ACA-683 promotion #8d, d5), the pure part:
 * the order in which a person's `staff_photo_hashes` rows are removed at the 30-day leaver purge,
 * a late return and the account erasure, the never-attached cleanup, and the counts the audit
 * carries. No Encore import, so it runs under a plain unit test; `staff-photo-hash-removal.ts`
 * implements the store with SQL under the academy's RLS context.
 *
 * Purpose: a staff photo hash can single out one person's photo, so it is personal data (DPIA
 * draft `dpia-staff-photo-hashes`): it goes with the person, not with the academy.
 * Boundary: pure; ids are whatever the store hands in (uuids in production).
 * Governing contract: Linear ACA-683 (ACA-2964, ACA-2965); CTO d5 brief, 1 Dec; ACA-2995 (held
 * copies: deleting them waits for the owner and the DPO).
 */

import { familyVisibleTarget, STAFF_PHOTO_PURPOSE } from "./notice-hold";

/** Rows with no staff id whose file is gone are deleted once they are this old (days). */
export const ORPHAN_HASH_DAYS = 1;
/** Staff ids per `removeStaffPhotoHashes` call at most. */
export const REMOVE_MAX_STAFF = 500;

/** One `staff_photo_hashes` row as removal needs it (never the pixel hash). */
export interface HashRowRef {
  /** The staff photo file the row was recorded for (its file row may be gone). */
  fileId: string;
  /** The staff record it is linked to (migration 17); null = never linked. */
  staffId: string | null;
  /** Hex of the stored bytes; '' for a form with no stored object (never compared). */
  byteSha256: string;
}

/** A file that may carry one of the photos: a media library copy, by source id or by bytes. */
export interface CopyRef {
  id: string;
  purpose: string;
  held: boolean;
  hidden: boolean;
  /** The staff photo it carries, recorded per source photo (migration 16). */
  staffPhotoSourceId: string | null;
  /** Hex of its stored bytes. */
  sha256: string | null;
}

/** What one person's removal reports (counts only, never an id of a copy, a hash or a name). */
export interface StaffHashRemoval {
  staffId: string;
  /** `staff_photo_hashes` rows deleted. */
  hashRows: number;
  /** Distinct staff photo files those rows were for. */
  photos: number;
  /** Family-visible copies found that are held, and stay held (nothing written to them). */
  heldCopiesKept: number;
  /** Family-visible copies found that are not held (nothing written to them either). */
  unheldCopies: number;
}

/**
 * The store `removeStaffPhotoHashRows` works on. Every method acts inside ONE academy (the
 * implementation runs it under that academy's RLS context); none of them reads a pixel hash.
 */
export interface HashRetentionStore {
  /** Rows linked to these staff records whose staff photo file row is gone (never a live file). */
  goneRowsOf(tenantId: string, staffIds: readonly string[]): Promise<HashRowRef[]>;
  /** Library copies carrying these photos: source id in `fileIds`, or stored bytes in `shas`. */
  copiesOf(
    tenantId: string,
    fileIds: readonly string[],
    shas: readonly string[],
  ): Promise<CopyRef[]>;
  /**
   * Delete the rows of these staff records for these files, re-checking in the same statement
   * that the file row is still gone; returns the rows deleted.
   */
  deleteRows(
    tenantId: string,
    staffIds: readonly string[],
    fileIds: readonly string[],
  ): Promise<{ staffId: string; fileId: string }[]>;
  /** Record one person's removal (counts only); `dedupeKey` is stable across retries. */
  audit(tenantId: string, removal: StaffHashRemoval, dedupeKey: string): Promise<void>;
}

const unique = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/** The family-visible library copies among `copies` (a staff photo file is never a copy). */
export function familyCopies(copies: readonly CopyRef[]): CopyRef[] {
  return copies.filter(
    (c) => !c.hidden && c.purpose !== STAFF_PHOTO_PURPOSE && familyVisibleTarget(c.purpose),
  );
}

/**
 * Per person: the rows to delete and the copies found for them. A copy counts for a person when
 * its recorded source is one of their photos, or its bytes equal one of their rows' byte hashes.
 */
export function removalPlan(
  rows: readonly HashRowRef[],
  copies: readonly CopyRef[],
): StaffHashRemoval[] {
  const byStaff = new Map<string, HashRowRef[]>();
  for (const r of rows) {
    if (r.staffId === null) continue;
    byStaff.set(r.staffId, [...(byStaff.get(r.staffId) ?? []), r]);
  }
  const family = familyCopies(copies);
  const out: StaffHashRemoval[] = [];
  for (const [staffId, mine] of [...byStaff].sort(([a], [b]) => a.localeCompare(b))) {
    const files = new Set(mine.map((r) => r.fileId));
    const shas = new Set(mine.flatMap((r) => (r.byteSha256 ? [r.byteSha256] : [])));
    const theirs = family.filter(
      (c) =>
        (c.staffPhotoSourceId !== null && files.has(c.staffPhotoSourceId)) ||
        (c.sha256 !== null && shas.has(c.sha256)),
    );
    out.push({
      staffId,
      hashRows: mine.length,
      photos: files.size,
      heldCopiesKept: theirs.filter((c) => c.held).length,
      unheldCopies: theirs.filter((c) => !c.held).length,
    });
  }
  return out;
}

/** A dedupe key that is the same on every retry of the same removal (no file id, no hash). */
export function removalDedupeKey(r: StaffHashRemoval): string {
  return `file.staff_photo_hashes_removed:${r.staffId}:${r.photos}:${r.hashRows}`;
}

/**
 * Remove these staff records' hash rows, in the order the DPIA sets (section 2): (1) only rows
 * whose file row is gone (a live file's rows, e.g. a new photo uploaded during a purge, stay);
 * (2) the person's family-visible library copies are found FIRST, by source photo id and by byte
 * hash, while the hashes can still find them: deleting held copies is excluded (CTO, pending the
 * owner and the DPO, ACA-2995), so they are kept as they are and nothing new is written about
 * them; (3) each person's removal is audited, counts only, under a key that is stable across
 * retries; (4) the rows are deleted. Idempotent: a second call finds nothing and audits nothing.
 * Runs whatever the flag says: deleting personal data needs no flag.
 */
export async function removeStaffPhotoHashRows(
  store: HashRetentionStore,
  tenantId: string,
  staffIds: readonly string[],
): Promise<{ removed: number; staff: StaffHashRemoval[] }> {
  const wanted = unique(staffIds);
  if (wanted.length === 0) return { removed: 0, staff: [] };
  const rows = (await store.goneRowsOf(tenantId, wanted)).filter(
    (r) => r.staffId !== null && wanted.includes(r.staffId),
  );
  if (rows.length === 0) return { removed: 0, staff: [] };
  const fileIds = unique(rows.map((r) => r.fileId));
  const shas = unique(rows.flatMap((r) => (r.byteSha256 ? [r.byteSha256] : [])));
  const copies = await store.copiesOf(tenantId, fileIds, shas);
  const plan = removalPlan(rows, copies);
  // Audit before the delete with a stable key: a delete that fails is retried and the retry's
  // audit is the same event; an audit that fails leaves the rows for the retry.
  for (const p of plan) await store.audit(tenantId, p, removalDedupeKey(p));
  const deleted = await store.deleteRows(
    tenantId,
    plan.map((p) => p.staffId),
    fileIds,
  );
  return { removed: deleted.length, staff: plan };
}

/** One unlinked row as the never-attached cleanup sees it. */
export interface UnlinkedRowRef {
  fileId: string;
  /** Whether the file row is still there (then it may still be attached). */
  live: boolean;
  recordedAt: Date;
}

/**
 * The never-attached cleanup (DPIA section 3 item 6): files whose rows have no staff id, whose
 * file row is gone, and that were recorded at least `ORPHAN_HASH_DAYS` ago. Such an upload never
 * became a staff photo and no person can be linked to it.
 */
export function orphanFiles(
  rows: readonly UnlinkedRowRef[],
  now: Date,
  days = ORPHAN_HASH_DAYS,
): string[] {
  const cutoff = now.getTime() - days * 86_400_000;
  return unique(
    rows.filter((r) => !r.live && r.recordedAt.getTime() <= cutoff).map((r) => r.fileId),
  );
}
