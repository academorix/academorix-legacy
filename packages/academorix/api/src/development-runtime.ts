import type { CertificatesPdf } from "./development";

/*
 * The runtime half of the development contract part. `development.ts` is generated (from
 * tools/scripts/data/contract-parts/development.json) and re-exports this file, so every name
 * is still imported from "./development".
 */

/** The PDF bytes of a `CertificatesPdf` (its `content` is base64). */
export const certificatesPdfBytes = (file: CertificatesPdf): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(file.content), (c) => c.charCodeAt(0));
