import { EXPORT_FILE_TTL_MS } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { careFiles } from "./bucket";
import { removeVariants } from "./derive";
import { FileRow } from "./entities";
import { getOrm } from "./orm";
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

/** Rows one sweep takes. */
const PURGE_BATCH = 200;

/** Queue the file's removal; called inside the transaction that records the file. */
export async function scheduleExportExpiry(
  em: EntityManager,
  tenantId: string,
  fileId: string,
  objectKey: string,
  now: Date,
): Promise<void> {
  await em.execute(
    `INSERT INTO export_expiry (object_key, tenant_id, file_id, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (object_key) DO NOTHING`,
    [
      objectKey,
      fromPublicId("tenant", tenantId),
      fromPublicId("file", fileId),
      new Date(now.getTime() + EXPORT_FILE_TTL_MS),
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
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const f = await em.findOne(FileRow, { id: fileId as never, purpose: EXPORT_PURPOSE });
        // The object goes first: if that fails the row stays and the next sweep tries again.
        await careFiles.remove(r.object_key).catch((e: unknown) => {
          // An object already gone (quarantined, or removed by an earlier, interrupted sweep).
          warn("files: export object not removed", {
            fileId,
            error: e instanceof Error ? e.message : "unknown",
          });
        });
        if (f) {
          await removeVariants(f.objectKey, f.variants);
          await em.nativeDelete(FileRow, { id: f.id });
        }
      });
      await dequeueScan(r.object_key);
      await withGlobal(orm, (em) =>
        em.execute("DELETE FROM export_expiry WHERE object_key = ?", [r.object_key]),
      );
      removed++;
    } catch (e) {
      warn("files: export purge failed; it is retried on the next sweep", {
        fileId,
        error: e instanceof Error ? e.message : "unknown",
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
