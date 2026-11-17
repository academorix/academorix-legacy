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
import { removePrefix, videoJobsPrefix } from "./video-job-files";
import {
  isVideoStorageRefusal,
  MATCH_VIDEO_PURPOSE,
  videoDeletionStorage,
  type MatchVideoStorage,
} from "./video-storage";

/*
 * files' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, the erased
 * academy's objects go first — every `files` row's key in the private `care-files` bucket, its
 * derived variants, and the same key in the public `brand-assets` bucket when a logo was
 * promoted there — then every tenant-owned row and the global `scan_queue` keys. Keys come from
 * the academy's own rows (read inside withTenant); the one listing is the academy's own
 * `<tenant uuid>/video-jobs/` prefix, where AWS Batch video jobs write outputs that have no row
 * (video-job-files.ts). With the real video bucket (video-storage.ts) the academy's whole
 * `<tenant uuid>/video/` and `<tenant uuid>/skills/` prefixes are removed too, in-flight multipart
 * uploads included (`removeTenantObjects`); deletion needs the bucket and keys but not the privacy
 * switch; with no bucket there is nothing of the academy to erase, so that refusal is logged and
 * the pass goes on. A missing object on a redelivery is ignored, so the whole pass is idempotent. `requested` / `cancelled` change nothing.
 */
async function removeObjects(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const keys = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ object_key: string; purpose: string; size_bytes: number }[]>(
      `SELECT object_key, purpose, size_bytes FROM files WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return rows;
  });
  let storage: MatchVideoStorage | null = null;
  for (const row of keys) {
    const key = row.object_key;
    // A match video (video analysis) is stored in parts.
    if (row.purpose === MATCH_VIDEO_PURPOSE || row.purpose === SKILL_CLIP_PURPOSE) {
      storage ??= await videoDeletionStorage();
      const size = Number(row.size_bytes);
      await storage.remove(key, size, storage.partSizeFor(size)).catch(() => undefined);
    }
    await careFiles.remove(key).catch(() => undefined);
    for (const v of VARIANTS) await careFiles.remove(variantKey(key, v)).catch(() => undefined);
    // A promoted brand logo is copied under the same key in the public bucket.
    await brandAssets.remove(key).catch(() => undefined);
    for (const v of VARIANTS) await brandAssets.remove(variantKey(key, v)).catch(() => undefined);
  }
  // The real video bucket: everything under the academy's prefixes, rows or not.
  await (storage ?? (await videoDeletionStorage()))
    .removeTenantObjects(fromPublicId("tenant", tenantId))
    .catch((e) => {
      // Only the closed bucket's refusal is skipped; a real storage error retries the erasure.
      if (!isVideoStorageRefusal(e)) throw e;
      warn("files: video bucket erasure skipped (the video bucket is not configured)");
    });
  // Video job outputs (results, any clip) have no files row: the academy's whole prefix goes.
  const jobObjects = await removePrefix(videoJobsPrefix(tenantId));
  return keys.length + jobObjects;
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
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "files-tenant-erasure", {
  handler: onTenantErasure,
});
