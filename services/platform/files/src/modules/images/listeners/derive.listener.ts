import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { warn } from "encore.dev/log";

import { publishBrandAsset } from "../functions/brand-assets.function";
import { STAFF_PHOTO_PURPOSE } from "../../files/actions/notice-hold";
import { ORIGINAL } from "../../files/actions/staff-photo-hash";
import { noteStaffPhotoHash } from "../../files/actions/staff-photo-hashes";
import { SITE_IMAGE_PURPOSE } from "../../files/functions/site-image-purpose.function";
import { variantKey, variantMime } from "../../files/services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { HEIC_BRANDS } from "../functions/content-sniff.function";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import { fileDerive, type FileDeriveV1 } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { loadHeicDecode, loadSharp } from "../functions/sharp-lazy.function";
import {
  isLogoIconVariant,
  renderSvgLogoVariants,
  type LogoIconVariant,
} from "../functions/svg-raster.function";
import { isSanitizedSvg, SVG_MIME } from "../functions/svg-sanitize.function";

/*
 * Image derivatives (row 2.64, §10.10). A roster, a coach card or an academy header must not pull
 * a 9 MB original: once a profile photo, academy logo or activity attachment scans `clean`, the
 * `files-derive` subscription writes bounded WebP copies (256 px and 1024 px on the long edge,
 * EXIF — and with it GPS — stripped, orientation baked in) beside the original under
 * `<objectKey>/v/<size>` in the same private bucket, and records the sizes on the file row.
 * `downloadUrl?variant=` signs a variant; until one exists it signs the original. The original
 * stays scan-gated exactly as before (variants exist only after a `clean` verdict).
 *
 * HEIC (an iPhone photo, Android / web can't show it) is decoded to raw RGBA pixels first
 * (`heic-decode`, a libheif WASM — the prebuilt sharp has no HEVC decoder), then rendered like any
 * other image. The pixel decode carries no metadata boxes, so a HEIC variant is EXIF / GPS free by
 * construction, and every client gets WebP it can render.
 *
 * An SVG academy logo (backlog V10, `branding.svgLogo`) gets the same two WebP sizes plus a PNG
 * set (favicons, Apple touch, maskable, email: `svg-raster.ts`). The stored SVG is the sanitiser's
 * output; it is checked again here and never rendered otherwise.
 */

export const VARIANTS = ["256", "1024"] as const;
/**
 * An academy website picture (`site_image`, sites revamp content contract §2) gets five widths
 * instead (`SITE_IMAGE_WIDTHS` in @academorix/domain: 192 for an avatar, then 480, 750, 960 and
 * 1600 for a page): the public site asks for one of them through `GET /sites/image`, never for
 * the original. Ascending; the last one is the largest, whose size the file row records.
 */
export const SITE_IMAGE_VARIANTS = ["192", "480", "750", "960", "1600"] as const;
export type Variant =
  | (typeof VARIANTS)[number]
  | (typeof SITE_IMAGE_VARIANTS)[number]
  | LogoIconVariant;
export const isVariant = (v: string): v is Variant =>
  (VARIANTS as readonly string[]).includes(v) ||
  (SITE_IMAGE_VARIANTS as readonly string[]).includes(v) ||
  isLogoIconVariant(v);

const DERIVED_PURPOSES: ReadonlySet<string> = new Set([
  "profile_photo",
  "brand_logo",
  "activity_attachment",
  // A Studio prop's reference image is drawn small on the board and in the prop list.
  "studio_prop_image",
  // Messages (2.70): an image attachment and a link preview's image render through a variant,
  // so a chat bubble never loads a full-size original and no EXIF / GPS reaches another member.
  "message",
  "link_preview",
  // A goal check-in photo (row 2.33): often a child, so the shown copy carries no EXIF / GPS.
  "goal_photo",
  // An auto story's photo (assistant stories): children, so the shown copy carries no EXIF / GPS.
  "story_media",
  // community (spec 055): members only ever get the derived copy, so EXIF / GPS never leaves.
  "community_media",
  // A staff official photo (2026-11-14): shown only as its EXIF-free copy, signed by tenancy.
  "staff_official_photo",
  // The website's share image (ACA-712): only its EXIF-free 1024 px copy is ever made public.
  "site_share_image",
  // An academy website picture: the public only ever gets a derived width, EXIF / GPS stripped.
  "site_image",
]);

export const isDerivable = (f: Pick<FileEntity, "purpose" | "mime">): boolean =>
  DERIVED_PURPOSES.has(f.purpose) &&
  f.mime.startsWith("image/") &&
  // SVG is accepted for academy logos only; anywhere else it is never rendered.
  (f.mime !== SVG_MIME || f.purpose === "brand_logo");

/** One bounded WebP. sharp writes no metadata unless asked, so EXIF / GPS / XMP never carry over. */
export const renderVariant = async (bytes: Buffer, px: number): Promise<Buffer> =>
  (await loadSharp())(bytes, { limitInputPixels: 64_000_000 })
    .rotate()
    .resize({ width: px, height: px, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();

/**
 * One website width (`site_image`): `px` wide (never enlarged), at most twice as tall, WebP with
 * no metadata, orientation baked in.
 */
export const renderWidthVariant = async (bytes: Buffer, px: number): Promise<Buffer> =>
  (await loadSharp())(bytes, { limitInputPixels: 64_000_000 })
    .rotate()
    .resize({ width: px, height: px * 2, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();

/** Decoded pixels (HEIC): raw RGBA, all metadata already gone, so nothing carries over either. */
export interface Pixels {
  data: Buffer;
  width: number;
  height: number;
}

/** One bounded WebP from decoded pixels (no EXIF orientation to bake in — there is none). */
export const renderPixelsVariant = async (p: Pixels, px: number): Promise<Buffer> =>
  (await loadSharp())(p.data, { raw: { width: p.width, height: p.height, channels: 4 } })
    .resize({ width: px, height: px, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();

// --- HEIC --------------------------------------------------------------------------------------------

/**
 * A HEIC upload: declared so, or the bytes say so (`ftyp` box's major brand) — iOS sometimes
 * mislabels the mime. Anything else takes the sharp path, whose decoders sniff for themselves.
 */
export const isHeic = (bytes: Buffer, mime: string): boolean => {
  if (mime === "image/heic" || mime === "image/heif") return true;
  return (
    bytes.length >= 12 &&
    bytes.toString("latin1", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(bytes.toString("latin1", 8, 12).replace(/\0/g, " ").trim())
  );
};

const decodeHeicPixels = async (bytes: Buffer): Promise<Pixels> => {
  const decodeHeic = await loadHeicDecode();
  const { width, height, data } = await decodeHeic({ buffer: bytes });
  return { width, height, data: Buffer.from(data.buffer, data.byteOffset, data.byteLength) };
};

let heicDecoder: (bytes: Buffer) => Promise<Pixels> = decodeHeicPixels;

/** The test seam (provider-fakes brief, like `overrideScanProvider`): swap the HEIC decoder. */
export function overrideHeicDecoder(impl: ((bytes: Buffer) => Promise<Pixels>) | null) {
  heicDecoder = impl ?? decodeHeicPixels;
}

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
  const isSite = f.purpose === SITE_IMAGE_PURPOSE;
  // A website picture made before a width existed (750, 192) gets just the missing widths.
  const missing = isSite ? SITE_IMAGE_VARIANTS.filter((v) => !f.variants.includes(v)) : [];
  if (f.variants.length && !missing.length) return f.variants.filter(isVariant);
  const original = await careFiles.download(f.objectKey);
  const rendered: [Variant, Buffer][] = [];
  try {
    if (f.mime === SVG_MIME) {
      // Only what the sanitiser itself wrote reaches the renderer.
      if (!isSanitizedSvg(original)) throw new Error("stored svg is not sanitised");
      for (const r of await renderSvgLogoVariants(original, VARIANTS))
        if (isVariant(r.name)) rendered.push([r.name, r.bytes]);
    } else if (f.purpose === SITE_IMAGE_PURPOSE) {
      // JPEG / PNG / WebP only (checked at upload): sharp's own decoders, no HEIC path.
      for (const v of missing) rendered.push([v, await renderWidthVariant(original, Number(v))]);
    } else if (isHeic(original, f.mime)) {
      const pixels = await heicDecoder(original);
      for (const v of VARIANTS) rendered.push([v, await renderPixelsVariant(pixels, Number(v))]);
    } else {
      for (const v of VARIANTS) rendered.push([v, await renderVariant(original, Number(v))]);
    }
  } catch (e) {
    // An image no decoder reads keeps serving its original.
    warn("files: image can't be derived", {
      fileId,
      mime: f.mime,
      error: e instanceof Error ? e.message : "unknown",
    });
    return [];
  }
  for (const [v, bytes] of rendered)
    await careFiles.upload(variantKey(f.objectKey, v), bytes, { contentType: variantMime(v) });
  const made = rendered.map(([v]) => v);
  // A website picture keeps the widths it already had, in the list's order.
  const done: Variant[] = isSite
    ? SITE_IMAGE_VARIANTS.filter((v) => made.includes(v) || f.variants.includes(v))
    : made;
  // A website picture's size is its largest width's (the page sets width / height from it, so
  // nothing shifts while it loads).
  const largest = isSite ? rendered.find(([v]) => v === "1600")?.[1] : undefined;
  const size = largest ? await (await loadSharp())(largest).metadata() : null;
  const row = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const r = await em.findOne(FileRow, { id: fileId as never });
    if (r) {
      r.variants = done;
      if (size?.width && size.height) {
        r.width = size.width;
        r.height = size.height;
      }
    }
    return r;
  });
  // Removed while we rendered: leave no orphaned copies behind.
  if (!row) {
    await removeVariants(f.objectKey, done);
    return [];
  }
  // ACA-683 #8d: a staff photo's widths are the copies anyone is ever handed (and can save and
  // upload again), so each one's content hash is kept beside the original's. Flag on only (#8d
  // d4): off, `noteStaffPhotoHash` returns before decoding and no row (oriented included) is written.
  if (f.purpose === STAFF_PHOTO_PURPOSE) {
    await noteStaffPhotoHash(tenantId, fileId, ORIGINAL, original, f.mime);
    for (const [v, bytes] of rendered)
      await noteStaffPhotoHash(tenantId, fileId, v, bytes, variantMime(v));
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
