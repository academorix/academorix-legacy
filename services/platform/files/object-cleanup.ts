import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { recordSystemAudit } from "./audit-publish";
import { brandAssets, errorClass, isObjectNotFound } from "./bucket";
import { getOrm } from "./orm";
import { withStorageRetry } from "./storage-retry";
import { careFilesOps, type PrefixBucket } from "./video-job-files";

/*
 * Object cleanup (C-12, docs/plans/c12-file-deletion-failures-2026-11-17.md sections 6.1, 6.3, 6.5).
 *
 * The key of an object must outlive its `files` row until the object is confirmed gone. No storage
 * call runs inside an open transaction (F34, ACA-1700), so a caller that deletes a row first tries
 * the removal with no transaction open (`tryRemoveObjects`, each delete retried), then records the
 * keys that still failed here in the SAME short transaction that drops the row (`recordCleanup`).
 * The hourly sweep (`sweepObjectCleanup`) retries an entry with backoff (5 min, 15 min, 1 h, 6 h,
 * then daily), deleting it once the object is gone. At the fifth failed attempt, once, it writes
 * the audit line `file.object_cleanup_stuck` (object key and attempts, never a name) and a `warn`
 * with the count, the operator's signal for a permissions regression.
 *
 * `object_cleanup` is global by design (like `scan_queue` and `export_expiry`): bucket, object
 * key, tenant uuid, a reason word and an error class name only.
 *
 * Writers (C-12 step 3, ACA-1779): `removeOwnedFiles` (every purpose but the strict ones, which
 * throw instead), the video purges (`removePending`, `purgeMatchVideo`, `purgeSkillClip`, a
 * superseded pending upload) and the quarantine of an infected or unscannable upload.
 */

/** Why an object is to be removed (the migration's `reason` column). */
export type CleanupReason =
  | "removed_owned"
  | "erasure"
  | "export_expired"
  | "quarantine"
  | "video_purge";

export type CleanupBucketName = "care-files" | "brand-assets";

export interface CleanupRow {
  bucket: CleanupBucketName;
  objectKey: string;
  /** The academy's public id (`ten_…`). */
  tenantId: string;
  reason: CleanupReason;
}

/** Only `remove` is needed; a bucket is never passed as a value (Encore's parser rejects it). */
export type RemoveOnlyBucket = Pick<PrefixBucket, "remove">;

export const brandAssetsOps: PrefixBucket = {
  remove: (key) => brandAssets.remove(key),
  list: (query) => brandAssets.list(query),
};

const BUCKETS: Record<CleanupBucketName, RemoveOnlyBucket> = {
  "care-files": careFilesOps,
  "brand-assets": brandAssetsOps,
};

/** Rows one sweep takes. */
export const CLEANUP_BATCH = 100;
/** The attempt at which a row is audited and warned about, once. */
export const STUCK_ATTEMPTS = 5;
/** Backoff after the Nth failed attempt: 5 min, 15 min, 1 h, 6 h, then daily. */
const BACKOFF_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000];
const DAILY_MS = 24 * 60 * 60_000;
export const backoffMs = (attempts: number): number => BACKOFF_MS[attempts - 1] ?? DAILY_MS;

/**
 * Remove each key. An object already gone (`ObjectNotFound`) counts as removed; any other error is
 * a failure, reported by key and error class name (never the message). Every key is tried.
 */
export async function removeObjectsStrict(
  bucket: RemoveOnlyBucket,
  keys: string[],
): Promise<{ failed: { key: string; error: string }[] }> {
  const failed: { key: string; error: string }[] = [];
  for (const key of keys) {
    try {
      await bucket.remove(key);
    } catch (e) {
      if (!isObjectNotFound(e)) failed.push({ key, error: errorClass(e) });
    }
  }
  return { failed };
}

/**
 * Record keys to remove, inside the caller's transaction (so a rollback leaves no entry). A key
 * already recorded stays as it is.
 */
export async function recordCleanup(em: EntityManager, rows: CleanupRow[]): Promise<void> {
  if (!rows.length) return;
  const values = rows.map(() => "(?, ?, ?::uuid, ?)").join(", ");
  await em.execute(
    `INSERT INTO object_cleanup (bucket, object_key, tenant_id, reason) VALUES ${values}
     ON CONFLICT (bucket, object_key) DO NOTHING`,
    rows.flatMap((r) => [r.bucket, r.objectKey, fromPublicId("tenant", r.tenantId), r.reason]),
  );
}

/** An object to remove: its bucket and key (the tenant and reason are given when it is recorded). */
export interface CleanupKey {
  bucket: CleanupBucketName;
  objectKey: string;
}

/** Cleanup rows for keys, all for one academy and one reason. */
export const cleanupRows = (
  tenantId: string,
  reason: CleanupReason,
  keys: readonly CleanupKey[],
): CleanupRow[] => keys.map((k) => ({ ...k, tenantId, reason }));

/**
 * Try to remove each key, with no transaction open (F34); each delete is retried
 * (`storage-retry.ts`) and an object already gone counts as removed. Every key is tried. Returns
 * the keys that still failed, for the caller to record (`recordCleanup`) in the same transaction
 * that drops their row, so the hourly sweep retries them instead of the object being lost (C-12).
 * Never throws; the log carries a count and error class names only.
 */
export async function tryRemoveObjects(
  keys: readonly CleanupKey[],
  buckets: Record<CleanupBucketName, RemoveOnlyBucket> = BUCKETS,
): Promise<CleanupKey[]> {
  const left: CleanupKey[] = [];
  const errors = new Set<string>();
  for (const k of keys) {
    try {
      await withStorageRetry(() => buckets[k.bucket].remove(k.objectKey));
    } catch (e) {
      left.push(k);
      errors.add(errorClass(e));
    }
  }
  if (left.length)
    warn("files: object removal failed; recorded for the cleanup sweep", {
      count: left.length,
      errors: [...errors],
    });
  return left;
}

interface DueRow {
  id: string;
  bucket: CleanupBucketName;
  object_key: string;
  tenant_id: string;
  attempts: number;
  stuck_audited: boolean;
}

/**
 * Retry every due entry across tenants. The due read holds `FOR UPDATE SKIP LOCKED` for the
 * batch's transaction, so two overlapping sweeps never take the same entry. Returns the counts.
 */
export async function sweepObjectCleanup(
  now = new Date(),
  buckets: Record<CleanupBucketName, RemoveOnlyBucket> = BUCKETS,
): Promise<{ removed: number; failed: number; stuck: number }> {
  const orm = await getOrm();
  return withGlobal(orm, async (em) => {
    const due = await em.execute<DueRow[]>(
      `SELECT id::text, bucket, object_key, tenant_id::text, attempts, stuck_audited
         FROM object_cleanup WHERE next_attempt_at <= ?
        ORDER BY next_attempt_at LIMIT ${CLEANUP_BATCH} FOR UPDATE SKIP LOCKED`,
      [now],
    );
    let removed = 0;
    let failed = 0;
    let stuck = 0;
    for (const r of due) {
      const { failed: f } = await removeObjectsStrict(buckets[r.bucket], [r.object_key]);
      if (!f.length) {
        await em.execute("DELETE FROM object_cleanup WHERE id = ?::uuid", [r.id]);
        removed++;
        continue;
      }
      failed++;
      const attempts = r.attempts + 1;
      const error = f[0]!.error;
      let audited = r.stuck_audited;
      if (attempts >= STUCK_ATTEMPTS && !audited) {
        try {
          await recordSystemAudit(toPublicId("tenant", r.tenant_id), "File cleanup", {
            action: "file.object_cleanup_stuck",
            scopePath: "",
            target: { type: "file", id: r.object_key, label: r.bucket },
            changes: [
              { field: "attempts", after: attempts, class: "internal" },
              { field: "error", after: error, class: "internal" },
            ],
            dedupeKey: `file.object_cleanup_stuck:${r.id}`,
          });
          audited = true;
          stuck++;
        } catch (e) {
          warn("files: object cleanup stuck audit not written; retried on the next attempt", {
            error: errorClass(e),
          });
        }
      }
      await em.execute(
        `UPDATE object_cleanup SET attempts = ?, next_attempt_at = ?, last_error = ?, stuck_audited = ?
          WHERE id = ?::uuid`,
        [attempts, new Date(now.getTime() + backoffMs(attempts)), error, audited, r.id],
      );
    }
    if (stuck > 0)
      warn("files: object removals are stuck after repeated attempts", {
        count: stuck,
        attempts: STUCK_ATTEMPTS,
      });
    return { removed, failed, stuck };
  });
}

export const objectCleanupSweep = api(
  { expose: false, method: "POST", path: "/internal/files/object-cleanup-sweep" },
  async (): Promise<{ removed: number; failed: number; stuck: number }> => sweepObjectCleanup(),
);

export const _objectCleanup = new CronJob("files-object-cleanup", {
  title: "Retry object removals that failed, and flag the stuck ones",
  every: "1h",
  endpoint: objectCleanupSweep,
});
