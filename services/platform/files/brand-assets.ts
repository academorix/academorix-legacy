import { brandAssets, careFiles } from "./bucket";
import type { FileEntity } from "./entities";

type BrandFile = Pick<FileEntity, "purpose" | "ownerId" | "status" | "objectKey" | "mime">;

/** Only an academy logo attached to its academy goes public; nothing else ever does. */
export const isBrandAsset = (f: Pick<BrandFile, "purpose" | "ownerId">): boolean =>
  f.purpose === "brand_logo" && f.ownerId != null;

/** The logo's stable public address (the object appears once the scan says `clean`). */
export const brandAssetUrl = (f: Pick<BrandFile, "purpose" | "ownerId" | "objectKey">) =>
  isBrandAsset(f) ? brandAssets.publicUrl(f.objectKey) : null;

/** Copy a clean, attached logo into the public bucket. Idempotent (same key, same bytes). */
export async function publishBrandAsset(f: BrandFile): Promise<boolean> {
  if (!isBrandAsset(f) || f.status !== "clean") return false;
  await brandAssets.upload(f.objectKey, await careFiles.download(f.objectKey), {
    contentType: f.mime,
  });
  return true;
}
