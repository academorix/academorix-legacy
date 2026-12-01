import { variantKey, variantMime } from "../../files/services/bucket.service";
import { brandAssets, careFiles } from "../../../infra/buckets";
import type { FileEntity } from "../../../database/entities/entities";
import { SVG_MIME } from "./svg-sanitize.function";

type BrandFile = Pick<
  FileEntity,
  "purpose" | "ownerId" | "status" | "objectKey" | "mime" | "variants"
>;

/**
 * The website's share image (ACA-712, SEO audit A5): the picture a link preview shows when the
 * academy's site is shared. Uploaded through the files service, attached to the academy by
 * `attachSiteShareImage` (`site.content.edit`), and published ONLY as its derived 1024 px WebP
 * (EXIF / GPS-free, `derive.ts`): the original as uploaded never reaches the public bucket.
 */
export const SITE_SHARE_IMAGE_PURPOSE = "site_share_image";
/** The derived copy a share image is published as. */
export const SITE_SHARE_IMAGE_VARIANT = "1024";

/**
 * Only an academy logo or the website's share image, attached to its academy, goes public;
 * nothing else ever does.
 */
export const isBrandAsset = (f: Pick<BrandFile, "purpose" | "ownerId">): boolean =>
  (f.purpose === "brand_logo" || f.purpose === SITE_SHARE_IMAGE_PURPOSE) && f.ownerId != null;

/**
 * The logo's stable public address (the object appears once the scan says `clean`). An SVG logo
 * (backlog V10) answers its `email` PNG copy: emails cannot show SVG, and the vector itself is
 * never published (see `publishBrandAsset`).
 */
export const brandAssetUrl = (f: Pick<BrandFile, "purpose" | "ownerId" | "objectKey" | "mime">) =>
  !isBrandAsset(f)
    ? null
    : f.purpose === SITE_SHARE_IMAGE_PURPOSE
      ? brandAssets.publicUrl(variantKey(f.objectKey, SITE_SHARE_IMAGE_VARIANT))
      : brandAssets.publicUrl(f.mime === SVG_MIME ? variantKey(f.objectKey, "email") : f.objectKey);

/**
 * Copy a clean, attached logo — and its derived variants, once written — into the public bucket
 * under the same keys. Idempotent (same key, same bytes). An SVG original stays private: only its
 * raster copies are public, so no browser is handed the vector from a public address. A share
 * image publishes its EXIF-free derived copy only (it appears once `derive.ts` wrote it).
 */
export async function publishBrandAsset(f: BrandFile): Promise<boolean> {
  if (!isBrandAsset(f) || f.status !== "clean") return false;
  if (f.purpose === SITE_SHARE_IMAGE_PURPOSE) {
    if (!f.variants.includes(SITE_SHARE_IMAGE_VARIANT as never)) return false;
    const key = variantKey(f.objectKey, SITE_SHARE_IMAGE_VARIANT);
    await brandAssets.upload(key, await careFiles.download(key), {
      contentType: variantMime(SITE_SHARE_IMAGE_VARIANT),
    });
    return true;
  }
  if (f.mime !== SVG_MIME)
    await brandAssets.upload(f.objectKey, await careFiles.download(f.objectKey), {
      contentType: f.mime,
    });
  for (const v of f.variants) {
    const key = variantKey(f.objectKey, v);
    await brandAssets.upload(key, await careFiles.download(key), { contentType: variantMime(v) });
  }
  return true;
}
