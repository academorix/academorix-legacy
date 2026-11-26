import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "../../lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../platform/tenancy/events";
import { errorClass, isObjectNotFound, variantKey } from "./bucket";
import { VARIANTS } from "./derive";
import { brandAssetsOps } from "./object-cleanup";
import { getOrm } from "./orm";
import { SKILL_CLIP_PURPOSE } from "./skill-clip-purpose";
import { careFilesOps, removePrefix, type PrefixBucket } from "./video-job-files";
import { FAKE_PART_BYTES, MATCH_VIDEO_PURPOSE, videoStorage } from "./video-storage";

/*
 * files' part of tenant erasure (docs/policies/tenant-erasure.md): on `due`, the erased
 * academy's objects go first — every `files` row's key in the private `care-files` bucket, its
 * derived variants, and, for a `brand_logo` row only, the same key in the public `brand-assets`
 * bucket — then the academy's whole exact `<tenant uuid>/` prefix is listed in both buckets and
 * whatever is left goes too (objects with no row: Batch video job outputs, video parts, orphans of
 * earlier failures). Only after the final listing is empty do the tenant-owned rows and the global
 * `scan_queue` keys go and the receipt is published.
 *
 * Nothing is swallowed (C-12): an object already gone counts as removed, any other bucket error
 * makes the pass THROW before `handleTenantErasure`, so no receipt is published, the keys are still
 * in the rows, the academy stays `erasing` and Pub/Sub redelivers. The whole pass is idempotent.
 * The error carries counts and error class names only, never a key, file name or message.
 * `requested` / `cancelled` change nothing.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The academy's exact object prefix, `<tenant uuid>/`. The trailing slash is what keeps another
 * academy's keys out of a listing (`<uuid>` alone would also match `<uuid>2…`); the uuid is
 * checked first so a malformed id can never widen the prefix.
 */
export function tenantObjectPrefix(tenantId: string): string {
  const uuid = fromPublicId("tenant", tenantId);
  if (!UUID.test(uuid)) throw new Error("files erasure: the academy id is not a uuid");
  const prefix = `${uuid}/`;
  if (!prefix.endsWith("/") || prefix.length !== 37)
    throw new Error("files erasure: unexpected object prefix");
  return prefix;
}

/** Remove one object: already gone counts as removed; any other error is recorded by class name. */
async function removeKey(bucket: PrefixBucket, key: string, failed: string[]): Promise<void> {
  try {
    await bucket.remove(key);
  } catch (e) {
    if (!isObjectNotFound(e)) failed.push(errorClass(e));
  }
}

async function countUnder(bucket: PrefixBucket, prefix: string): Promise<number> {
  let n = 0;
  for await (const _ of bucket.list({ prefix })) n++;
  return n;
}

async function removeObjects(tenantId: string): Promise<number> {
  const prefix = tenantObjectPrefix(tenantId);
  const orm = await getOrm();
  const keys = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ object_key: string; purpose: string; size_bytes: number }[]>(
      `SELECT object_key, purpose, size_bytes FROM files WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    );
    return rows;
  });
  const failed: string[] = [];
  for (const row of keys) {
    const key = row.object_key;
    // A match video (video analysis) is stored in parts (its own remove never throws; the prefix
    // pass below removes any part it could not and the final listing proves it).
    if (row.purpose === MATCH_VIDEO_PURPOSE || row.purpose === SKILL_CLIP_PURPOSE)
      await videoStorage()
        .remove(key, Number(row.size_bytes), FAKE_PART_BYTES)
        .catch(() => undefined);
    await removeKey(careFilesOps, key, failed);
    for (const v of VARIANTS) await removeKey(careFilesOps, variantKey(key, v), failed);
    // A promoted brand logo is copied under the same key in the public bucket (brand-assets.ts).
    if (row.purpose === "brand_logo") {
      await removeKey(brandAssetsOps, key, failed);
      for (const v of VARIANTS) await removeKey(brandAssetsOps, variantKey(key, v), failed);
    }
  }
  // Everything else under the academy's exact prefix has no row (video job outputs, parts,
  // orphans): list and remove it, in both buckets.
  let swept = 0;
  for (const bucket of [careFilesOps, brandAssetsOps]) {
    try {
      swept += await removePrefix(prefix, bucket);
    } catch (e) {
      failed.push(errorClass(e));
    }
  }
  // The pass is done only when nothing is left under the prefix.
  let left = 0;
  for (const bucket of [careFilesOps, brandAssetsOps]) {
    try {
      left += await countUnder(bucket, prefix);
    } catch (e) {
      failed.push(errorClass(e));
    }
  }
  if (failed.length || left > 0)
    throw new Error(
      `files erasure: objects not removed (${failed.length} failures${
        failed.length ? `: ${[...new Set(failed)].join(", ")}` : ""
      }; ${left} left under the academy prefix); the pass is retried on redelivery`,
    );
  return keys.length + swept;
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
    // object_cleanup entries go only now, with the objects confirmed gone (listing empty above).
    globalTables: { scan_queue: "tenant_id", object_cleanup: "tenant_id" },
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "files-tenant-erasure", {
  handler: onTenantErasure,
});
