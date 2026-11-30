import { hasPdfMagic } from "../../files/functions/pdf-magic.function";
import { SVG_MIME } from "./svg-sanitize.function";

/*
 * ACA-2218 (security finding F-15). A declared type is only a claim: before `storeUpload` writes
 * anything, the first bytes of the body (its magic bytes) must say the same family of file. HTML,
 * a script or an executable labelled `image/png` or `application/pdf` is refused and nothing is
 * stored. Pure and synchronous: it reads at most the first 1024 bytes.
 *
 *   application/pdf   `%PDF-` within the first 1024 bytes (the same rule as `pdf-magic.ts`).
 *   image/*           a JPEG, PNG, WebP or HEIC/HEIF header. Any of the four passes for any declared
 *                     picture type: iOS sometimes labels a HEIC photo `image/jpeg` (see `derive.ts`),
 *                     the image decoders sniff the real format, and what clients render is the
 *                     derived WebP. What is refused is anything that is not a picture at all.
 *   audio/* (voice)   an MP4/M4A (`ftyp`), AAC (ADTS / ADIF), MP3 (ID3 / frame sync), WebM or Ogg
 *                     header, for the same reason (recorders differ in what they call a file).
 *   image/svg+xml     not sniffed here: the sanitiser parses and rebuilds every SVG (`svg-sanitize.ts`).
 *   video/*           not sniffed here: a video arrives as parts (`<objectKey>/p/<n>`), only the
 *                     first carries a header; it is never downloadable or public, and the analysis
 *                     worker decodes it (a file that is not a video fails there).
 *   anything else     refused: `requestUpload` admits no other type, so a slot with one is wrong.
 */

const WINDOW = 1024;

/**
 * ISO-BMFF major brands meaning HEIC / HEIF (https://github.com/strukturag/libheif/issues/83).
 * Shared with `derive.ts`, which picks the HEIC decoder by the same brands.
 */
export const HEIC_BRANDS: ReadonlySet<string> = new Set([
  "mif1",
  "msf1",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
]);

/** The refusal a person sees when the bytes are not what the file claims to be. */
export const CONTENT_MISMATCH_MESSAGE =
  "This file's contents don't match its file type. Upload the original file instead";

const at = (b: Uint8Array, offset: number, sig: readonly number[]): boolean =>
  b.length >= offset + sig.length && sig.every((v, i) => b[offset + i] === v);

const ascii = (b: Uint8Array, offset: number, text: string): boolean =>
  at(
    b,
    offset,
    Array.from(text, (c) => c.charCodeAt(0)),
  );

/** The `ftyp` box's major brand (ISO-BMFF: MP4, M4A, MOV, HEIC), or null. */
function ftypBrand(b: Uint8Array): string | null {
  if (b.length < 12 || !ascii(b, 4, "ftyp")) return null;
  return Buffer.from(b.subarray(8, 12)).toString("latin1").replace(/\0/g, " ").trim();
}

const isJpeg = (b: Uint8Array) => at(b, 0, [0xff, 0xd8, 0xff]);
const isPng = (b: Uint8Array) => at(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isWebp = (b: Uint8Array) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP");
const isHeif = (b: Uint8Array) => {
  const brand = ftypBrand(b);
  return brand !== null && HEIC_BRANDS.has(brand);
};

/** True when the bytes start like a JPEG, PNG, WebP or HEIC/HEIF picture. */
export const looksLikePicture = (b: Uint8Array): boolean =>
  isJpeg(b) || isPng(b) || isWebp(b) || isHeif(b);

/** True when the bytes start like an MP4/M4A, AAC, MP3, WebM or Ogg recording. */
export function looksLikeRecording(b: Uint8Array): boolean {
  if (ftypBrand(b) !== null) return true; // MP4 / M4A (audio/mp4, audio/x-m4a)
  if (ascii(b, 0, "ID3") || ascii(b, 0, "ADIF") || ascii(b, 0, "OggS")) return true;
  if (at(b, 0, [0x1a, 0x45, 0xdf, 0xa3])) return true; // EBML: WebM
  // An MPEG audio frame (MP3) or an ADTS frame (AAC): 11 sync bits, then a non-reserved layer/version.
  return b.length >= 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0 && (b[1]! & 0x18) !== 0x08;
}

/**
 * Whether the bytes match the declared type's family (see the table above). `mime` is the slot's
 * declared type, already lower-case without parameters.
 */
export function contentMatchesType(mime: string, bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, WINDOW);
  if (mime === SVG_MIME || mime.startsWith("video/")) return true;
  if (mime === "application/pdf") return hasPdfMagic(head);
  if (mime.startsWith("image/")) return looksLikePicture(head);
  if (mime.startsWith("audio/")) return looksLikeRecording(head);
  return false;
}
