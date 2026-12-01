import { SITE_DOWNLOAD_PURPOSE } from "./site-download-purpose.function";

/*
 * Finding 47: a `site_download` slot holds a PDF, and a declared type is only a claim. A real PDF
 * starts with the magic bytes `%PDF-` (the spec lets a few bytes of junk come first, so the marker
 * may sit within the first 1024 bytes, which is also what every reader accepts). Anything else is
 * refused before it can be attached to a public page. Pure and synchronous: the callers
 * (`completeUpload`, the scan layer) read the bytes.
 */

const MARKER = "%PDF-";
const WINDOW = 1024;

/** The message and the catalogue code a person sees for a refused download. */
export const NOT_A_PDF_CODE = "files_website_download_is_not_a_pdf";
export const NOT_A_PDF_MESSAGE =
  "This file isn't a PDF. Export it as a PDF from your document tool and upload it again";

/** True when the bytes carry the `%PDF-` marker within the first 1024 bytes. */
export function hasPdfMagic(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.subarray(0, WINDOW)).includes(MARKER, 0, "latin1");
}

/** Whether a purpose's bytes must pass the PDF check (today only a website download). */
export const needsPdfMagic = (purpose: string): boolean => purpose === SITE_DOWNLOAD_PURPOSE;
