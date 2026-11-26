import { fromPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { brandAssets, careFiles, variantKey } from "./bucket";
import { VARIANTS } from "./derive";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import { REMOVING_STATUS, withStorageRetry } from "./storage-retry";
import { videoJobsPrefix } from "./video-job-files";
import { FAKE_PART_BYTES, MATCH_VIDEO_PURPOSE, videoStorage } from "./video-storage";

/*
 * files' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, the erased
 * academy's objects go first — every `files` row's key in the private `care-files` bucket, its
 * derived variants, and the same key in the public `brand-assets` bucket when a logo was
 * promoted there — then every tenant-owned row and the global `scan_queue` keys. Keys come from
 * the academy's own rows (read inside withTenant); the one listing is the academy's own
 * `<tenant uuid>/video-jobs/` prefix, where AWS Batch video jobs write outputs that have no row
 * (video-job-files.ts). `requested` / `cancelled` change nothing.
 *
 * No storage call runs inside an open transaction (F34, ACA-1700): a short transaction reads the
 * keys and marks every row `removing` (no URL is signed for it any more); the bucket deletes run
 * with no transaction open, each retried (storage-retry.ts), an object already gone counting as
 * removed; only then does handleTenantErasure drop the rows. A delete that still fails is
 * counted, every other key is still tried, and the run throws: the rows stay (`removing`), no
 * receipt is sent, and the redelivery finds the same keys again. So no row is dropped while its
 * object is still in the bucket, and the whole pass stays idempotent.
 */
interface KeyRow {
  object_key: string;
  purpose: string;
  size_bytes: number;
}

/** Thrown when a bucket delete still fails after its retries; the subscription redelivers. */
export class ErasureStorageIncomplete extends Error {
  constructor(readonly failed: number) {
    super(`files erasure: ${failed} object deletion(s) failed; the redelivery retries them`);
    this.name = "ErasureStorageIncomplete";
  }
}

async function removeObjects(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const uuid = fromPublicId("tenant", tenantId);
  const rows = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const found = await em.execute<KeyRow[]>(
      `SELECT object_key, purpose, size_bytes FROM files WHERE tenant_id = ?::uuid`,
      [uuid],
    );
    if (found.length)
      await em.execute(`UPDATE files SET status = ? WHERE tenant_id = ?::uuid`, [
        REMOVING_STATUS,
        uuid,
      ]);
    return found;
  });
  let failed = 0;
  const attempt = (op: () => Promise<unknown>) =>
    withStorageRetry(op).catch(() => {
      failed++;
    });
  for (const row of rows) {
    const key = row.object_key;
    // A match video (video analysis) is stored in parts.
    if (row.purpose === MATCH_VIDEO_PURPOSE || row.purpose === SKILL_CLIP_PURPOSE)
      await attempt(() => videoStorage().remove(key, Number(row.size_bytes), FAKE_PART_BYTES));
    await attempt(() => careFiles.remove(key));
    for (const v of VARIANTS) await attempt(() => careFiles.remove(variantKey(key, v)));
    // A promoted brand logo is copied under the same key in the public bucket.
    await attempt(() => brandAssets.remove(key));
    for (const v of VARIANTS) await attempt(() => brandAssets.remove(variantKey(key, v)));
  }
  // Video job outputs (results, any clip) have no files row: the academy's whole prefix goes.
  let jobObjects = 0;
  for await (const entry of careFiles.list({ prefix: videoJobsPrefix(tenantId) })) {
    await attempt(() => careFiles.remove(entry.name));
    jobObjects++;
  }
  if (failed) {
    // Counts only: no key, name or person.
    warn("files: tenant erasure left objects for the redelivery", { tenantId, failed });
    throw new ErasureStorageIncomplete(failed);
  }
  return rows.length + jobObjects;
}

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  if (msg.version !== 1 || msg.kind !== "due")
    return handleTenantErasure(
      (m) => tenantErasureHandled.publish(m),
      "files",
      await getOrm(),
      msg,
    );
  await removeObjects(msg.tenantId);
  return handleTenantErasure((m) => tenantErasureHandled.publish(m), "files", await getOrm(), msg, {
    globalTables: { scan_queue: "tenant_id" },
    // The certificate of erasure is made after this run and kept for retention.audit.years
    // (ACA-854, erasure-certificate.ts): a redelivered `due` must not take it.
    retained: ["erasure_certificates"],
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "files-tenant-erasure", {
  handler: onTenantErasure,
});
