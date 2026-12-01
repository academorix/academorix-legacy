import { createHash } from "node:crypto";

import { ASSISTANT_ATTACHMENT_PURPOSE } from "@academorix/domain";

import { HEIC_BRANDS } from "../../images/functions/content-sniff.function";
import { loadHeicDecode, loadSharp } from "../../images/functions/sharp-lazy.function";
import { SVG_MIME } from "../../images/functions/svg-sanitize.function";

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
 *   - HEIC / HEIF: `heic-decode` (libheif WASM, as `derive.ts`), already RGBA, chosen by the
 *     bytes' `ftyp` brand (a declared type is a claim: a PNG declared as HEIC still decodes
 *     through sharp, and a HEIC whose brand is unknown but declared so still tries heic-decode).
 * The hash is SHA-256 over `px1:<width>x<height>:rgba8:` followed by the pixel bytes.
 * SVG is never decoded (it is accepted for an academy logo only and carries no staff photo);
 * an image no decoder reads is compared by the SHA-256 of its bytes only.
 *
 * Other forms of the same pixels (#8d d3, adversarial verify; `decodedImageForms`):
 *   - with its EXIF orientation APPLIED, when it has a tag other than 1 (`oriented`): a metadata
 *     stripper that bakes the orientation in (ImageMagick `-auto-orient -strip`, a canvas export
 *     to PNG) turns a phone portrait's stored pixels into the rotated ones, so a staff photo's
 *     original keeps this form too, and an upload's both forms are compared;
 *   - each further frame of an animated upload (WebP, GIF; `frames`), as displayed, read in
 *     batches of at most `MAX_FRAMES` frames and `MAX_DECODE_PIXELS` pixels up to `MAX_FRAMES_TOTAL`
 *     frames (ACA-2993 item 3): a staff photo hidden behind a blank first frame, or deep in a long
 *     animation, still matches; an animation longer than that is `truncated` and refused;
 *   - a declared `video/*` upload is read for an image too (`sniffedMime`, ACA-2993 item 2): the
 *     bytes decide, so a staff photo relabelled as a video still matches.
 *
 * Every staff official photo keeps these hashes (its original and each derived width the academy
 * ever serves, 256 and 1024 px WebP, since those are the only copies anyone can download) in
 * `staff_photo_hashes`, which outlives the file: a withdrawn, replaced or rejected photo still
 * matches after its file is gone, while the person is staff or inside the 30-day leaver window.
 * It is personal data (it can single out that person's photo) and does not outlive the person: the
 * leaver purge, a late return and the account erasure delete it (#8d d5,
 * `staff-photo-hash-removal.ts`). Recorded only while the flag is on (#8d d4, CTO ruling 0,
 * `hashRecordingAllowed`): with it off no staff photo byte is read, decoded or hashed and no row
 * is written; the backfill covers the photos that exist when it turns on (a photo withdrawn or
 * deleted while it was off can't be matched: ACA-2993 item 15).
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

/**
 * Frames of an animated upload decoded in one batch at most (each one as displayed); a batch is
 * also kept under `MAX_DECODE_PIXELS` in total (ACA-2993 item 3: an animation over 100 frames, or
 * over 64 M pixels in all, is read in several batches instead of its first frame only).
 */
export const MAX_FRAMES = 100;

/**
 * Frames of one animated upload compared at most, over all its batches. A longer animation is not
 * fully read: its hashes are flagged `truncated`, which the match counts as an unknown state and
 * refuses (fail safe, as an unreadable staff photo does). A real upload is far below it (the
 * upload size limit allows a few hundred frames at most).
 */
export const MAX_FRAMES_TOTAL = 2000;

/** The variant key of an original in `staff_photo_hashes` (a derived width is its size word). */
export const ORIGINAL = "";

/**
 * The variant key of an original's form with its EXIF orientation applied (only when it has a tag
 * other than 1; its byte hash is '' since no such file is stored).
 */
export const ORIENTED = "oriented";

/**
 * Whether staff photo bytes may be processed at all (#8d d4, CTO ruling 0 + option (b)): read,
 * decoded, hashed, and their hashes (`staff_photo_hashes`, the oriented form included) or a copy's
 * source photo id (`files.staff_photo_source_id`) stored. Only while the flag
 * `staffPhoto.hideUnacknowledgedPublished` is ON for the academy: off, or unreadable (`null`),
 * nothing about a staff photo's bytes is processed or stored (an unreadable flag is no consent to
 * process; the match itself still counts it as on and refuses, `matchVerdict`).
 */
export const hashRecordingAllowed = (flagOn: boolean | null): boolean => flagOn === true;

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

/**
 * A declared type whose bytes are sniffed for an image (ACA-2993 item 2): a staff photo uploaded
 * declared as `video/*` is still an image to every viewer that decodes it, so the bytes decide,
 * not the label. Only up to `MAX_SNIFF_BYTES` (a real video above it is never an image the slot's
 * own size limit would take).
 */
export const sniffedMime = (mime: string): boolean => mime.startsWith("video/");

/** Largest declared-video upload read to look for an image (the image upload limit). */
export const MAX_SNIFF_BYTES = 10 * 1024 * 1024;

/** Whether an upload of this purpose and type is compared with the staff photos. */
export function hashCheckedUpload(purpose: string, mime: string): boolean {
  if (UNCHECKED_UPLOAD_PURPOSES.has(purpose)) return false;
  if (sniffedMime(mime)) return true;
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
  return heicBrand(bytes);
}

/** The bytes carry a HEIC / HEIF `ftyp` brand (whatever type was declared). */
export function heicBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    b.toString("latin1", 4, 8) === "ftyp" &&
    HEIC_BRANDS.has(b.toString("latin1", 8, 12).replace(/\0/g, " ").trim())
  );
}

/** Every decoded form of one image the match compares (see the header). */
export interface DecodedForms {
  /** The first frame's pixels as stored (no orientation applied); null when undecodable. */
  pixel: string | null;
  /** The same with its EXIF orientation applied; null when it has none (or it is 1). */
  oriented: string | null;
  /** Each further frame of an animation, as displayed (empty for a still image). */
  frames: string[];
  /**
   * Some frames of a long animation were not compared (over `MAX_FRAMES_TOTAL`, or a batch could
   * not be decoded): the compared forms are not all of the image. Absent / false = all compared.
   */
  truncated?: boolean;
}

const NO_FORMS: DecodedForms = { pixel: null, oriented: null, frames: [] };

async function heicForms(bytes: Uint8Array): Promise<DecodedForms> {
  const decode = await loadHeicDecode();
  const { width, height, data } = await decode({ buffer: bytes });
  if (width * height > MAX_DECODE_PIXELS) return NO_FORMS;
  const pixel = pixelHash({
    width,
    height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  });
  // libheif applies the container's own rotation / mirror: nothing else to orient.
  return { pixel, oriented: null, frames: [] };
}

async function sharpForms(bytes: Uint8Array): Promise<DecodedForms> {
  const sharp = await loadSharp();
  const open = (pages: number, page = 0) =>
    sharp(bytes, { limitInputPixels: MAX_DECODE_PIXELS, ignoreIcc: true, pages, page });
  const rgba = (img: ReturnType<typeof open>) =>
    img.toColourspace("srgb").ensureAlpha().raw({ depth: "uchar" }).toBuffer({
      resolveWithObject: true,
    });
  const meta = await open(1).metadata();
  const first = await rgba(open(1));
  if (first.info.channels !== 4) return NO_FORMS;
  const pixel = pixelHash({ width: first.info.width, height: first.info.height, data: first.data });
  let oriented: string | null = null;
  if (meta.orientation !== undefined && meta.orientation > 1) {
    const o = await rgba(open(1).rotate());
    if (o.info.channels === 4)
      oriented = pixelHash({ width: o.info.width, height: o.info.height, data: o.data });
  }
  const frames: string[] = [];
  let truncated = false;
  const total = meta.pages ?? 1;
  const w = first.info.width;
  const h = meta.pageHeight ?? first.info.height;
  if (total > 1 && h > 0) {
    // ACA-2993 item 3: the further frames are read in batches, each under the decode pixel limit
    // (so a long or large animation is no longer compared on its first frame only), up to
    // `MAX_FRAMES_TOTAL` frames; anything not read marks the forms `truncated`.
    const perBatch = Math.max(1, Math.min(MAX_FRAMES, Math.floor(MAX_DECODE_PIXELS / (w * h))));
    const wanted = Math.min(total, MAX_FRAMES_TOTAL);
    truncated = total > wanted;
    const frameBytes = w * h * 4;
    try {
      for (let start = 1; start < wanted; start += perBatch) {
        const n = Math.min(perBatch, wanted - start);
        const batch = await rgba(open(n, start));
        if (batch.info.channels !== 4 || batch.data.length < frameBytes * n) {
          truncated = true;
          break;
        }
        for (let i = 0; i < n; i++)
          frames.push(
            pixelHash({
              width: w,
              height: h,
              data: batch.data.subarray(i * frameBytes, (i + 1) * frameBytes),
            }),
          );
      }
    } catch {
      // A batch that cannot be decoded: what was compared so far counts, the rest is unknown.
      truncated = true;
    }
  }
  return { pixel, oriented, frames, ...(truncated ? { truncated } : {}) };
}

/**
 * Every decoded form of these bytes (see the header for the formats and the decode). Never throws
 * for bad input: an image no decoder reads answers no forms (the caller compares its bytes).
 */
export async function decodedImageForms(bytes: Uint8Array, mime: string): Promise<DecodedForms> {
  if (mime === SVG_MIME) return NO_FORMS;
  // The bytes decide the decoder, never the declared type alone.
  if (heicBrand(bytes)) {
    try {
      return await heicForms(bytes);
    } catch {
      return NO_FORMS;
    }
  }
  try {
    return await sharpForms(bytes);
  } catch {
    if (!looksHeic(bytes, mime)) return NO_FORMS;
  }
  try {
    return await heicForms(bytes);
  } catch {
    return NO_FORMS;
  }
}

/**
 * The decoded-image hash of the first frame as stored (see the header), or null when no decoder
 * reads the bytes (the caller then compares the byte hash only). Never throws for bad input.
 */
export async function decodedImageHash(bytes: Uint8Array, mime: string): Promise<string | null> {
  return (await decodedImageForms(bytes, mime)).pixel;
}

/**
 * Both hashes of one image: the pixels (null when undecodable), its other decoded forms
 * (orientation applied, further frames) and the bytes.
 */
export interface ImageHashes {
  pixel: string | null;
  /** The pixels with the EXIF orientation applied, when the image has a tag other than 1. */
  oriented?: string | null;
  /** Each further animation frame's pixels. */
  frames?: readonly string[];
  /** Not every frame of a long animation was compared (see `DecodedForms.truncated`). */
  truncated?: boolean;
  bytes: string;
}

export async function imageHashes(bytes: Uint8Array, mime: string): Promise<ImageHashes> {
  const f = await decodedImageForms(bytes, mime);
  return {
    pixel: f.pixel,
    oriented: f.oriented,
    frames: f.frames,
    ...(f.truncated ? { truncated: true } : {}),
    bytes: byteHash(bytes),
  };
}

/** Every pixel hash an upload is compared by (its forms, without duplicates). */
export function pixelCandidates(h: ImageHashes): string[] {
  const all = [h.pixel, h.oriented ?? null, ...(h.frames ?? [])];
  return [...new Set(all.filter((x): x is string => typeof x === "string" && x.length > 0))];
}

/** A staff photo hash row an upload matched: its file, whether the file still exists, its owner. */
export interface StaffPhotoMatch {
  fileId: string;
  /** The file row is still there (not withdrawn, replaced, rejected or purged; not being removed). */
  live: boolean;
  /** The staff record it is attached to (`stf_…`); null while not yet attached. */
  ownerId: string | null;
}

/**
 * Whether a stored hash row matches these hashes: any decoded form of the upload equals the row's
 * pixels, else exactly the same bytes (a row of a form with no stored file has '' bytes).
 */
export const hashesMatch = (
  upload: ImageHashes,
  row: { pixelSha256: string | null; byteSha256: string },
): boolean =>
  (row.pixelSha256 !== null && pixelCandidates(upload).includes(row.pixelSha256)) ||
  (row.byteSha256 !== "" && row.byteSha256 === upload.bytes);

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
