import { fromPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../../../tenancy/src/infra/topics";
import { errorClass, variantKey } from "../services/bucket.service";
import {
  SITE_SHARE_IMAGE_PURPOSE,
  SITE_SHARE_IMAGE_VARIANT,
} from "../../images/functions/brand-assets.function";
import { SITE_IMAGE_VARIANTS, VARIANTS } from "../../images/listeners/derive.listener";
import { CERTIFICATE_DIR } from "../actions/erasure-certificate.action";
import { brandAssetsOps } from "../actions/object-cleanup.action";
import { getOrm } from "../../../database/orm";
import { SKILL_CLIP_PURPOSE } from "../../video/functions/skill-clip-purpose.function";
import { VENUE_RECORDING_PURPOSE } from "../actions/venue-recording-purpose";
import { REMOVING_STATUS, withStorageRetry } from "../services/storage-retry.service";
import {
  careFilesOps,
  removePrefix,
  type PrefixBucket,
} from "../../video/actions/video-job-files.action";
import {
  isVideoStorageRefusal,
  MATCH_VIDEO_PURPOSE,
  videoDeletionStorage,
  type MatchVideoStorage,
} from "../../video/services/video-storage.service";

/*
 * files' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, the erased
 * academy's objects go first — every `files` row's key in the private `care-files` bucket, its
 * derived variants (every width of every purpose: a website picture has five), and, for a
 * `brand_logo` row, the same key and its variants in the public `brand-assets` bucket (for a
 * `site_share_image` row, its published 1024 px copy) — then the academy's whole exact
 * `<tenant uuid>/` prefix is listed in both buckets and whatever is left goes too (objects with no
 * row: Batch video job outputs under `<tenant uuid>/video-jobs/` (video-job-files.ts), video
 * parts, orphans of earlier failures).
 * With the real video bucket (video-storage.ts) the academy's whole `<tenant uuid>/video/` and
 * `<tenant uuid>/skills/` prefixes are removed there too, in-flight multipart uploads included
 * (`removeTenantObjects`); deletion needs the bucket and keys but not the privacy switch; with no
 * bucket there is nothing of the academy to erase, so that refusal is logged and the pass goes on.
 * The final listing covers the real video bucket too (`countTenantObjects`, the same two prefixes
 * and in-flight uploads): a video object that survived the removal (a listing not yet consistent,
 * a truncated page, an upload completed meanwhile) counts as left, so the receipt, which the
 * certificate of erasure lists (ACA-854), is never published while video of the academy remains.
 * Only after the final listing is empty do the tenant-owned rows and the global `scan_queue` and
 * `object_cleanup` keys go and the receipt is published. The one folder the sweep leaves is
 * `<tenant uuid>/erasure-certificate/`: the certificate of erasure is made after this run and kept
 * for retention.audit.years (ACA-854, erasure-certificate.ts), so a redelivered `due` must not
 * take it, like its `erasure_certificates` row. `requested` / `cancelled` change nothing.
 *
 * No storage call runs inside an open transaction (F34, ACA-1700): a short transaction reads the
 * keys and marks every row `removing` (no URL is signed for it any more); the bucket deletes run
 * with no transaction open, each retried (storage-retry.ts), an object already gone counting as
 * removed; only then does handleTenantErasure drop the rows.
 *
 * Nothing is swallowed (C-12): a delete that still fails is recorded by error class, every other
 * key is still tried, and the pass THROWS (ErasureStorageIncomplete) before `handleTenantErasure`:
 * the rows stay (`removing`), no receipt is published, the academy stays `erasing` and Pub/Sub
 * redelivers with the same keys. So no row is dropped while its object is still in the bucket, and
 * the whole pass stays idempotent. The error carries counts and error class names only, never a
 * key, file name or message.
 */
interface KeyRow {
  object_key: string;
  purpose: string;
  size_bytes: number;
}

/** Thrown when a bucket delete or listing still fails, or objects are left; Pub/Sub redelivers. */
export class ErasureStorageIncomplete extends Error {
  constructor(
    readonly failed: number,
    readonly left = 0,
    classes: readonly string[] = [],
  ) {
    super(
      `files erasure: objects not removed (${failed} failures${
        classes.length ? `: ${[...new Set(classes)].join(", ")}` : ""
      }; ${left} left under the academy prefix); the redelivery retries them`,
    );
    this.name = "ErasureStorageIncomplete";
  }
}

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

/**
 * Remove one object, retried (storage-retry.ts): already gone counts as removed; any other error
 * after the last attempt is recorded by class name.
 */
async function removeKey(bucket: PrefixBucket, key: string, failed: string[]): Promise<void> {
  try {
    await withStorageRetry(() => bucket.remove(key));
  } catch (e) {
    failed.push(errorClass(e));
  }
}

async function countUnder(
  bucket: PrefixBucket,
  prefix: string,
  keep: (name: string) => boolean,
): Promise<number> {
  let n = 0;
  for await (const entry of bucket.list({ prefix })) if (!keep(entry.name)) n++;
  return n;
}

/** Every width a purpose can have: the standard two and the website picture's five (Y11). */
const ALL_VARIANTS = [...new Set<string>([...VARIANTS, ...SITE_IMAGE_VARIANTS])];

async function removeObjects(tenantId: string): Promise<number> {
  const prefix = tenantObjectPrefix(tenantId);
  // The certificate of erasure is retained (ACA-854): never swept, never counted as left.
  const keep = (name: string) => name.startsWith(`${prefix}${CERTIFICATE_DIR}`);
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
  const failed: string[] = [];
  let storage: MatchVideoStorage | null = null;
  for (const row of rows) {
    const key = row.object_key;
    // A match video (video analysis) is stored in parts (the prefix pass below removes any part
    // left behind and the final listing proves it), each storage with its own part layout (K10).
    if (
      row.purpose === MATCH_VIDEO_PURPOSE ||
      row.purpose === SKILL_CLIP_PURPOSE ||
      row.purpose === VENUE_RECORDING_PURPOSE
    ) {
      const size = Number(row.size_bytes);
      await withStorageRetry(async () => {
        const s = (storage ??= await videoDeletionStorage());
        await s.remove(key, size, s.partSizeFor(size));
      }).catch((e: unknown) => {
        failed.push(errorClass(e));
      });
    }
    await removeKey(careFilesOps, key, failed);
    for (const v of ALL_VARIANTS) await removeKey(careFilesOps, variantKey(key, v), failed);
    // A promoted brand logo is copied under the same key in the public bucket (brand-assets.ts);
    // a website share image publishes only its 1024 px copy there.
    if (row.purpose === "brand_logo") {
      await removeKey(brandAssetsOps, key, failed);
      for (const v of VARIANTS) await removeKey(brandAssetsOps, variantKey(key, v), failed);
    } else if (row.purpose === SITE_SHARE_IMAGE_PURPOSE) {
      await removeKey(brandAssetsOps, variantKey(key, SITE_SHARE_IMAGE_VARIANT), failed);
    }
  }
  // The real video bucket: everything under the academy's video prefixes, rows or not. Only the
  // closed bucket's refusal is skipped (nothing of the academy is there); a real storage error
  // fails the pass for the redelivery.
  let videoSkipped = false;
  const videoRefused = () => {
    if (!videoSkipped)
      warn("files: video bucket erasure skipped (the video bucket is not configured)");
    videoSkipped = true;
  };
  try {
    await (storage ??= await videoDeletionStorage()).removeTenantObjects(uuid);
  } catch (e) {
    if (isVideoStorageRefusal(e)) videoRefused();
    else failed.push(errorClass(e));
  }
  // Everything else under the academy's exact prefix has no row (video job outputs, parts,
  // orphans): list and remove it, in both buckets.
  let swept = 0;
  for (const bucket of [careFilesOps, brandAssetsOps]) {
    try {
      swept += await removePrefix(prefix, bucket, keep);
    } catch (e) {
      failed.push(errorClass(e));
    }
  }
  // The pass is done only when nothing is left under the prefix.
  let left = 0;
  for (const bucket of [careFilesOps, brandAssetsOps]) {
    try {
      left += await countUnder(bucket, prefix, keep);
    } catch (e) {
      failed.push(errorClass(e));
    }
  }
  // And in the real video bucket: a fresh count of the academy's video prefixes, in-flight uploads
  // included. A survivor keeps the receipt (and so the certificate of erasure) waiting for the
  // redelivery; a count that fails proves nothing and fails the pass. Not configured: skipped.
  try {
    left += await (storage ??= await videoDeletionStorage()).countTenantObjects(uuid);
  } catch (e) {
    if (isVideoStorageRefusal(e)) videoRefused();
    else failed.push(errorClass(e));
  }
  if (failed.length || left > 0) {
    // Counts only: no key, name or person.
    warn("files: tenant erasure left objects for the redelivery", {
      tenantId,
      failed: failed.length,
      left,
    });
    throw new ErasureStorageIncomplete(failed.length, left, failed);
  }
  return rows.length + swept;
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
    // The certificate of erasure is made after this run and kept for retention.audit.years
    // (ACA-854, erasure-certificate.ts): a redelivered `due` must not take it.
    retained: ["erasure_certificates"],
  });
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "files-tenant-erasure", {
  handler: onTenantErasure,
});
