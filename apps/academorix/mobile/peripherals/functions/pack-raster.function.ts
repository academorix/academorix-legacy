/**
 * Purpose: `packRaster(rgba, width, height)`, a 1-bit `RasterImage` (the h1 raster: rows top to bottom, eight dots to
 *          a byte, most significant bit first, a set bit black) from RGBA pixels: how a receipt drawn on the phone (the
 *          platform's text engine shapes Arabic; read back with Skia's `makeImageFromView` and `readPixels`) becomes
 *          `receipt.raster` for the receipt printer.
 * Boundary: pure. Each pixel is laid over white by its alpha, then printed black when its luminance (ITU-R BT.601) is
 *           under `threshold`; no dithering, so text stays crisp. A size that is not whole and positive, or pixels that
 *           do not hold `width × height × 4` bytes, are a programming error (`RangeError`). The width must already be the
 *           paper's (384 or 576 dots); `receiptSchema` and the driver refuse a raster wider than the paper.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h4 (Arabic receipts print through the h1 raster path); h1 `RasterImage`.
 */
import type { RasterImage } from "@academorix/peripherals";

/** The default luminance under which a pixel prints black (0 to 255). */
const DEFAULT_THRESHOLD = 128;

/**
 * The packed 1-bit image of `rgba`.
 *
 * @example
 * packRaster(Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 255), 2, 1); // { width: 2, height: 1, data: Uint8Array [0x80] }
 * @throws RangeError when the size is not whole and positive or the pixels do not match it.
 */
export function packRaster(
  rgba: Uint8Array,
  width: number,
  height: number,
  threshold: number = DEFAULT_THRESHOLD,
): RasterImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new RangeError("packRaster: the image needs a positive whole width and height");
  if (rgba.length !== width * height * 4)
    throw new RangeError("packRaster: the pixels need width × height × 4 bytes");
  const rowBytes = Math.ceil(width / 8);
  const data = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const red = rgba[at] ?? 255;
      const green = rgba[at + 1] ?? 255;
      const blue = rgba[at + 2] ?? 255;
      const alpha = rgba[at + 3] ?? 0;
      const luminance = (299 * red + 587 * green + 114 * blue) / 1000;
      const overWhite = (luminance * alpha + 255 * (255 - alpha)) / 255;
      if (overWhite < threshold) {
        const index = y * rowBytes + (x >> 3);
        data[index] = (data[index] ?? 0) | (0x80 >> (x & 7));
      }
    }
  return { width, height, data };
}
