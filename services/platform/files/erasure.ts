import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { brandAssets, careFiles, variantKey } from "./bucket";
import { SITE_IMAGE_VARIANTS, VARIANTS } from "./derive";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import { removePrefix, videoJobsPrefix } from "./video-job-files";
import { FAKE_PART_BYTES, MATCH_VIDEO_PURPOSE, videoStorage } from "./video-storage";

/*
 * files' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, the erased
 * academy's objects go first — every `files` row's key in the private `care-files` bucket, its
 * derived variants (every width of every purpose: a website picture has five), and the same key in the public `brand-assets` bucket when a logo was
 * promoted there — then every tenant-owned row and the global `scan_queue` keys. Keys come from
 * the academy's own rows (read inside withTenant); the one listing is the academy's own
 * `<tenant uuid>/video-jobs/` prefix, where AWS Batch video jobs write outputs that have no row
 * (video-job-files.ts). A missing object on a redelivery is ignored, so the whole pass is
 * idempotent. `requested` / `cancelled` change nothing.
 */
/** Every width a purpose can have: the standard two and the website picture's five (Y11). */
const ALL_VARIANTS = [...new Set<string>([...VARIANTS, ...SITE_IMAGE_VARIANTS])];

async function removeObjects(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const keys = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ object_key: string; purpose: string; size_bytes: number }[]>(
      `SELECT object_key, purpose, size_bytes FROM files WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return rows;
  });
  for (const row of keys) {
    const key = row.object_key;
    // A match video (video analysis) is stored in parts.
    if (row.purpose === MATCH_VIDEO_PURPOSE || row.purpose === SKILL_CLIP_PURPOSE)
      await videoStorage()
        .remove(key, Number(row.size_bytes), FAKE_PART_BYTES)
        .catch(() => undefined);
    await careFiles.remove(key).catch(() => undefined);
    for (const v of ALL_VARIANTS) await careFiles.remove(variantKey(key, v)).catch(() => undefined);
    // A promoted brand logo is copied under the same key in the public bucket.
    await brandAssets.remove(key).catch(() => undefined);
    for (const v of ALL_VARIANTS)
      await brandAssets.remove(variantKey(key, v)).catch(() => undefined);
  }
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
