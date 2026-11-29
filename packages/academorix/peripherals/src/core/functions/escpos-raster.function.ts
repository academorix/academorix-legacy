/**
 * Purpose: `escposRaster`, the ESC/POS `GS v 0` bytes (normal size) that print a 1-bit image dot for dot: the way an
 *          Arabic receipt reaches a thermal printer, since printers do not shape Arabic.
 * Boundary: pure. The image must be whole and its data `ceil(width / 8) × height` bytes; a row is at most 128 bytes
 *           (1024 dots, the command's limit). A tall image is sent in bands of at most 255 rows, so every printer that
 *           takes `GS v 0` takes it; an image of up to 255 rows is one band, byte for byte Stackra's output.
 * Runtime: isomorphic
 * Governing contract: ACA-2792; ADR 0052 (copied from the raster path of Stackra
 *                     `core/functions/escpos-kitchen-ticket.function.ts`, see NOTICE).
 */
import type { RasterImage } from "../../contracts/types/raster-image.type";

/** GS. */
const GS = 0x1d;

/** The widest row `GS v 0` takes, in bytes. */
const MAX_ROW_BYTES = 128;

/** The tallest band sent in one `GS v 0`. */
const MAX_BAND_ROWS = 255;

/**
 * The bytes of `GS v 0` printing `raster`.
 *
 * @example
 * escposRaster({ width: 16, height: 1, data: Uint8Array.of(0xff, 0x00) }); // [GS, 0x76, 0x30, 0, 2, 0, 1, 0, 0xff, 0x00]
 * @throws RangeError when the size is not whole, the data does not match it, or a row is over 128 bytes.
 */
export function escposRaster(raster: RasterImage): Uint8Array {
  const { width, height, data } = raster;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new RangeError("escposRaster: the image needs a positive whole width and height");
  const rowBytes = Math.ceil(width / 8);
  if (rowBytes > MAX_ROW_BYTES)
    throw new RangeError(`escposRaster: a row is at most ${MAX_ROW_BYTES * 8} dots, got ${width}`);
  if (data.length !== rowBytes * height)
    throw new RangeError("escposRaster: a raster needs ceil(width / 8) × height bytes");
  const bytes: number[] = [];
  for (let top = 0; top < height; top += MAX_BAND_ROWS) {
    const rows = Math.min(MAX_BAND_ROWS, height - top);
    bytes.push(GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8);
    for (const byte of data.subarray(top * rowBytes, (top + rows) * rowBytes)) bytes.push(byte);
  }
  return Uint8Array.from(bytes);
}
