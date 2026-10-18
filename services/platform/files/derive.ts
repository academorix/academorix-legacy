import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";
import sharp from "sharp";

import { publishBrandAsset } from "./brand-assets";
import { careFiles, variantKey } from "./bucket";
import { FileRow, type FileEntity } from "./entities";
import { fileDerive, type FileDeriveV1 } from "./events";
import { getOrm } from "./orm";

/*
 * Image derivatives (row 2.64, §10.10). A roster, a coach card or an academy header must not pull
 * a 9 MB original: once a profile photo, academy logo or activity attachment scans `clean`, the
 * `files-derive` subscription writes bounded WebP copies (256 px and 1024 px on the long edge,
 * EXIF — and with it GPS — stripped, orientation baked in) beside the original under
 * `<objectKey>/v/<size>` in the same private bucket, and records the sizes on the file row.
 * `downloadUrl?variant=` signs a variant; until one exists it signs the original. The original
 * stays scan-gated exactly as before (variants exist only after a `clean` verdict).
 */

export const VARIANTS = ["256", "1024"] as const;
export type Variant = (typeof VARIANTS)[number];
export const isVariant = (v: string): v is Variant => (VARIANTS as readonly string[]).includes(v);

const DERIVED_PURPOSES: ReadonlySet<string> = new Set([
  "profile_photo",
  "brand_logo",
  "activity_attachment",
]);

export const isDerivable = (f: Pick<FileEntity, "purpose" | "mime">): boolean =>
  DERIVED_PURPOSES.has(f.purpose) && f.mime.startsWith("image/");

/** One bounded WebP. sharp writes no metadata unless asked, so EXIF / GPS / XMP never carry over. */
export const renderVariant = (bytes: Buffer, px: number): Promise<Buffer> =>
  sharp(bytes, { limitInputPixels: 64_000_000 })
    .rotate()
    .resize({ width: px, height: px, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();

/**
 * Write a clean, derivable file's variants and record them. Idempotent: a file that already has
 * them, isn't clean, or is gone answers without work. An image the decoder can't read answers []
 * and the original keeps serving.
 */
export async function deriveFile(tenantId: string, fileId: string): Promise<Variant[]> {
  const orm = await getOrm();
  const f = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(FileRow, { id: fileId as never }),
  );
  if (!f || f.status !== "clean" || !isDerivable(f)) return [];
  if (f.variants.length) return f.variants.filter(isVariant);
  const original = await careFiles.download(f.objectKey);
  const rendered: [Variant, Buffer][] = [];
  try {
    for (const v of VARIANTS) rendered.push([v, await renderVariant(original, Number(v))]);
  } catch (e) {
    // shortcut: HEIC needs an HEVC decoder the prebuilt sharp lacks, so a HEIC upload keeps
    // serving its original; add libheif-js (or a libvips build with libde265) to convert it.
    warn("files: image can't be derived", {
      fileId,
      mime: f.mime,
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
  for (const [v, bytes] of rendered)
    await careFiles.upload(variantKey(f.objectKey, v), bytes, { contentType: "image/webp" });
  const done = rendered.map(([v]) => v);
  const row = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const r = await em.findOne(FileRow, { id: fileId as never });
    if (r) r.variants = done;
    return r;
  });
  // Removed while we rendered: leave no orphaned copies behind.
  if (!row) {
    await removeVariants(f.objectKey, done);
    return [];
  }
  // An attached academy logo's variants go public with it.
  await publishBrandAsset(row);
  return done;
}

/** Remove a file's variant objects (best-effort, like the original's removal). */
export async function removeVariants(objectKey: string, variants: readonly string[]) {
  for (const v of variants.filter(isVariant))
    await careFiles
      .remove(variantKey(objectKey, v))
      .catch((e) => warn("files: variant remove failed", { objectKey, error: String(e) }));
}

/** Handler of `files-derive` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export const onFileDerive = (m: FileDeriveV1) => deriveFile(m.tenantId, m.fileId).then(() => {});

export const _derive = new Subscription(fileDerive, "files-derive", { handler: onFileDerive });
