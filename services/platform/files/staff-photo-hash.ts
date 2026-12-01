import { createHash } from "node:crypto";

import { ASSISTANT_ATTACHMENT_PURPOSE } from "@academorix/domain";

import { HEIC_BRANDS } from "./content-sniff";
import { loadHeicDecode, loadSharp } from "./sharp-lazy";
import { SVG_MIME } from "./svg-sanitize";

/*
 * Staff photo content match, the pure part (ACA-683 promotion #8d, d1). No Encore import, so it
 * runs under a plain unit test; `staff-photo-hashes.ts` reads and writes what these rules need.
 *
 * Every upload into a slot families or the public can see is compared with the academy's staff
 * official photos by an EXACT hash of the DECODED image: the pixels, not the file. So a copy whose
 * metadata was stripped (EXIF, XMP, ICC profile) or that was re-encoded without changing a pixel
 * (PNG at another compression level, a lossless WebP, a WebP variant saved as PNG) hashes the same.
 * A photo that was cropped, resized, rotated, filtered or re-encoded lossily has other pixels and
 * passes: that is the perceptual-hash gap, filed for phase 2 (no perceptual hash, no face
 * detection, no recognition of any kind).
 *
 * How the decode is done (`decodedImageHash`):
 *   - JPEG, PNG, WebP, GIF (first frame), AVIF and TIFF: sharp (libvips), first page only, EXIF
 *     orientation NOT applied and the embedded ICC profile ignored (`ignoreIcc`), so neither the
 *     orientation tag nor the colour profile, both metadata, changes the hash; the pixels are
 *     brought to 8-bit sRGB with an alpha channel (`RGBA`), so a palette, greyscale or opaque
 *     image without an alpha channel hashes the same as the same pixels stored as RGBA;
 *   - HEIC / HEIF: `heic-decode` (libheif WASM, as `derive.ts`), already RGBA.
 * The hash is SHA-256 over `px1:<width>x<height>:rgba8:` followed by the pixel bytes.
 * SVG is never decoded (it is accepted for an academy logo only and carries no staff photo);
 * an image no decoder reads is compared by the SHA-256 of its bytes only.
 *
 * Every staff official photo keeps these hashes (its original and each derived width the academy
 * ever serves, 256 and 1024 px WebP, since those are the only copies anyone can download) in
 * `staff_photo_hashes`, which outlives the file: a withdrawn, replaced, rejected or purged photo
 * still matches after its file is gone.
 *
 * An upload is REFUSED when it matches any staff photo that is not, right now, a shown photo whose
 * staff member acknowledged the notice: pending review, waiting for the notice acknowledgement,
 * withdrawn (or replaced, rejected, purged: its file is gone), not yet attached, or of a staff
 * member who left. Unknown state counts as refused (fail safe). Behind the platform flag
 * `staffPhoto.hideUnacknowledgedPublished` (off everywhere until the adversarial verify passes):
 * off, nothing is decoded or compared. An unreadable flag counts as on (as for #8c's refusals).
 */

/** The hash format version: a change of the canonical form must not match old rows by accident. */
export const PIXEL_HASH_PREFIX = "px1";

/** Pixels per decode at most (as `derive.ts`): a decompression bomb is refused, not decoded. */
export const MAX_DECODE_PIXELS = 64_000_000;

/** The variant key of an original in `staff_photo_hashes` (a derived width is its size word). */
export const ORIGINAL = "";

/**
 * Upload purposes only staff, operators or a machine ever read, so a staff photo there reaches no
 * family: the staff photo slot itself (the source), staff and finance papers, support and review
 * files, an Activity comment (workspace staff), an assistant question's attachment and a payment
 * dispute's evidence. Safety records (a pickup person's photo, an incident attachment, safeguarding
 * evidence, an injury's photo) are never refused either: child safety is never blocked (owner rule,
 * November 2026), and an incident may legitimately show a staff member. Every other purpose, and
 * any purpose added later, counts as family-visible until it is listed here (fail safe).
 */
export const UNCHECKED_UPLOAD_PURPOSES: ReadonlySet<string> = new Set([
  "staff_official_photo",
  "staff_credential",
  "staff_document",
  "entity_document",
  "expense_receipt",
  "finance_document",
  "dispute_evidence",
  "requirement_document",
  "support_file",
  "activity_attachment",
  ASSISTANT_ATTACHMENT_PURPOSE,
  // The safety records (`SAFETY_UPLOAD_PURPOSES` in api.ts; a test keeps the two in step).
  "pickup_photo",
  "incident_attachment",
  "safeguarding_evidence",
  "medical_media",
]);

/** Whether an upload of this purpose and type is compared with the staff photos. */
export function hashCheckedUpload(purpose: string, mime: string): boolean {
  if (UNCHECKED_UPLOAD_PURPOSES.has(purpose)) return false;
  return mime.startsWith("image/") && mime !== SVG_MIME;
}

/** SHA-256 of the bytes as stored (hex). */
export const byteHash = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/** The canonical pixel hash of decoded RGBA pixels. */
export function pixelHash(p: { width: number; height: number; data: Uint8Array }): string {
  return `${PIXEL_HASH_PREFIX}:${createHash("sha256")
    .update(`${PIXEL_HASH_PREFIX}:${p.width}x${p.height}:rgba8:`)
    .update(p.data)
    .digest("hex")}`;
}

/** HEIC / HEIF by declared type or by its `ftyp` brand (iOS sometimes mislabels the type). */
export function looksHeic(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/heic" || mime === "image/heif") return true;
  if (bytes.length < 12) return false;
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    b.toString("latin1", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(b.toString("latin1", 8, 12).replace(/\0/g, " ").trim())
  );
}

/**
 * The decoded-image hash (see the header for the formats and the decode), or null when no decoder
 * reads the bytes (the caller then compares the byte hash only). Never throws for bad input.
 */
export async function decodedImageHash(bytes: Uint8Array, mime: string): Promise<string | null> {
  if (mime === SVG_MIME) return null;
  try {
    if (looksHeic(bytes, mime)) {
      const decode = await loadHeicDecode();
      const { width, height, data } = await decode({ buffer: bytes });
      if (width * height > MAX_DECODE_PIXELS) return null;
      return pixelHash({
        width,
        height,
        data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      });
    }
    const sharp = await loadSharp();
    const { data, info } = await sharp(bytes, {
      limitInputPixels: MAX_DECODE_PIXELS,
      ignoreIcc: true,
      pages: 1,
    })
      .toColourspace("srgb")
      .ensureAlpha()
      .raw({ depth: "uchar" })
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 4) return null;
    return pixelHash({ width: info.width, height: info.height, data });
  } catch {
    return null;
  }
}

/** Both hashes of one image: the pixels (null when undecodable) and the bytes. */
export interface ImageHashes {
  pixel: string | null;
  bytes: string;
}

export async function imageHashes(bytes: Uint8Array, mime: string): Promise<ImageHashes> {
  return { pixel: await decodedImageHash(bytes, mime), bytes: byteHash(bytes) };
}

/** A staff photo hash row an upload matched: its file, whether the file still exists, its owner. */
export interface StaffPhotoMatch {
  fileId: string;
  /** The file row is still there (not withdrawn, replaced, rejected or purged; not being removed). */
  live: boolean;
  /** The staff record it is attached to (`stf_…`); null while not yet attached. */
  ownerId: string | null;
}

/** Whether a stored hash row matches these hashes (pixels, else exactly the same bytes). */
export const hashesMatch = (
  upload: ImageHashes,
  row: { pixelSha256: string | null; byteSha256: string },
): boolean =>
  (upload.pixel !== null && row.pixelSha256 === upload.pixel) || row.byteSha256 === upload.bytes;

/**
 * The verdict on one upload. Refused (with the matched staff photo file ids, for the audit) when:
 *   - a matched staff photo is not live (withdrawn, replaced, rejected or purged) or not attached
 *     to a staff record yet (just uploaded, before its submit);
 *   - a live one is not in `cleared` (tenancy's shown photos minus those waiting for the notice:
 *     pending review, rejected, replaced, left, waiting for the acknowledgement);
 *   - the state is unknown: `cleared` null (tenancy did not answer) while there are matches, or
 *     `incomplete` (a staff photo's hashes could not be worked out) whatever the matches.
 * Never refused for an unchecked purpose / type, nor with the flag off.
 */
export function matchVerdict(input: {
  /** The flag: null = unreadable (counts as on). */
  flagOn: boolean | null;
  purpose: string;
  mime: string;
  matches: readonly StaffPhotoMatch[];
  /** Shown photos whose staff member acknowledged the notice; null = no answer. */
  cleared: ReadonlySet<string> | null;
  /** Some staff photo of the academy has no hash yet and its bytes could not be read. */
  incomplete: boolean;
}): { refused: boolean; fileIds: string[] } {
  if (!hashCheckedUpload(input.purpose, input.mime)) return { refused: false, fileIds: [] };
  if (input.flagOn === false) return { refused: false, fileIds: [] };
  const blocking = input.matches.filter(
    (m) => !m.live || !m.ownerId || input.cleared === null || !input.cleared.has(m.fileId),
  );
  const fileIds = [...new Set(blocking.map((m) => m.fileId))].sort();
  return { refused: blocking.length > 0 || input.incomplete, fileIds };
}
