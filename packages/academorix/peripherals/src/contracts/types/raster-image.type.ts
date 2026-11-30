/**
 * Purpose: `RasterImage`, a 1-bit image a printer prints dot for dot: rows top to bottom, each packed eight dots to a
 *          byte, most significant bit first, a set bit printing black.
 * Boundary: a type only. A row takes `ceil(width / 8)` bytes, so `data` holds `ceil(width / 8) × height` bytes. The
 *           renderer that shaped the text (Arabic included) produced it; printers never shape text.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (Arabic receipts and labels print as raster); ADR 0052 (copied from Stackra, see NOTICE).
 */

/** A packed 1-bit image. */
export interface RasterImage {
  /** Width in dots. */
  readonly width: number;

  /** Height in dots. */
  readonly height: number;

  /** The packed rows. */
  readonly data: Uint8Array;
}
