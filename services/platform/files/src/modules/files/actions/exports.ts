import { ASSISTANT_ATTACHMENT_PURPOSE, EXPORT_FILE_TTL_MS } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { careFiles, errorClass, isObjectNotFound, variantKey } from "../services/bucket";
import { isVariant } from "../../images/listeners/derive";
import { FileRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { dequeueScan } from "./scan";

/*
 * Export files (row 20.14). A queued export — a report, the ledger journal, a pay run's bank
 * file, the marketing report — is stored by its owning service through `storeGenerated` with
 * purpose `export`: scanned like any file, downloadable only by the member who started the
 * export (the file's uploader; `downloadUrl` gives this purpose no permission bypass), and kept
 * `EXPORT_FILE_TTL_MS` (one day). After that the object and the row are removed for good: a pay
 * run's bank file carries full IBANs, so it never outlives the day it was asked for.
 *
 * `export_expiry` is the purge's queue, global by design (ids + object key only); the hourly
 * sweep removes each due file inside its own tenant.
 */

export const EXPORT_PURPOSE = "export";

/**
 * The purposes this queue removes: export files (one day) and assistant attachments (ACA-1513,
 * one day after upload, `ASSISTANT_ATTACHMENT_TTL_MS`). Any other purpose is never removed here.
 */
const EXPIRING_PURPOSES = [EXPORT_PURPOSE, ASSISTANT_ATTACHMENT_PURPOSE];

/** Rows one sweep takes. */
const PURGE_BATCH = 200;

/** Queue the file's removal; called inside the transaction that records the file. */
export async function scheduleExportExpiry(
  em: EntityManager,
  tenantId: string,
  fileId: string,
  objectKey: string,
  now: Date,
  ttlMs: number = EXPORT_FILE_TTL_MS,
): Promise<void> {
  await em.execute(
    `INSERT INTO export_expiry (object_key, tenant_id, file_id, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (object_key) DO NOTHING`,
    [
      objectKey,
      fromPublicId("tenant", tenantId),
      fromPublicId("file", fileId),
      new Date(now.getTime() + ttlMs),
    ],
  );
}

/** Remove every export file past its day: the object, its row, its scan-queue entry. */
export async function purgeExpiredExports(now = new Date()): Promise<{ removed: number }> {
  const orm = await getOrm();
  const due = await withGlobal(orm, (em) =>
    em.execute<{ object_key: string; tenant_id: string; file_id: string }[]>(
      `SELECT object_key, tenant_id::text, file_id::text FROM export_expiry
        WHERE expires_at <= ? ORDER BY expires_at LIMIT ${PURGE_BATCH}`,
      [now],
    ),
  );
  let removed = 0;
  for (const r of due) {
    const tenantId = toPublicId("tenant", r.tenant_id);
    const fileId = toPublicId("file", r.file_id);
    try {
      const kept = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const f = await em.findOne(FileRow, {
          id: fileId as never,
          purpose: { $in: EXPIRING_PURPOSES },
        });
        // The object goes first: if that fails the row and the expiry entry stay and the next
        // sweep tries again (C-12). An object already gone (quarantined, or removed by an
        // earlier, interrupted sweep) counts as removed. The log line carries the error class
        // name only, never a message, key or file name.
        const keys = [
          r.object_key,
          ...(f ? f.variants.filter(isVariant).map((v) => variantKey(f.objectKey, v)) : []),
        ];
        let failed = false;
        for (const key of keys) {
          try {
            await careFiles.remove(key);
          } catch (e) {
            if (isObjectNotFound(e)) continue;
            warn("files: export object not removed; kept for the next sweep", {
              fileId,
              error: errorClass(e),
            });
            failed = true;
          }
        }
        if (failed) return true;
        if (f) await em.nativeDelete(FileRow, { id: f.id });
        return false;
      });
      if (kept) continue;
      await dequeueScan(r.object_key);
      await withGlobal(orm, (em) =>
        em.execute("DELETE FROM export_expiry WHERE object_key = ?", [r.object_key]),
      );
      removed++;
    } catch (e) {
      warn("files: export purge failed; it is retried on the next sweep", {
        fileId,
        error: errorClass(e),
      });
    }
  }
  return { removed };
}

export const exportPurge = api(
  { expose: false, method: "POST", path: "/internal/files/export-purge" },
  async (): Promise<{ removed: number }> => purgeExpiredExports(),
);

export const _exportPurge = new CronJob("files-export-purge", {
  title: "Remove export files a day after they were made",
  every: "1h",
  endpoint: exportPurge,
});
