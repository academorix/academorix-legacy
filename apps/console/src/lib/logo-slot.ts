/*
 * #16: which background an uploaded logo is made for, from its pixels. A mostly-bright mark
 * (a white wordmark) belongs on dark backgrounds; anything else on light ones. Transparent
 * pixels are ignored, so a PNG's empty canvas never counts as "white". Only a suggestion: the
 * owner can switch the slot. Measured from the local preview (an object URL), so no CORS.
 */

export type LogoSlot = "light" | "dark";

/** RGBA bytes → the slot, or null when there is nothing opaque to measure. */
export function slotForPixels(rgba: ArrayLike<number>): LogoSlot | null {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3]! / 255;
    if (a < 0.5) continue;
    // Relative luminance (sRGB coefficients; gamma ignored — a coarse bright / dark split).
    sum += (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) / 255;
    weight += 1;
  }
  if (weight === 0) return null;
  return sum / weight > 0.7 ? "dark" : "light";
}

/** Load `url` into a small canvas and suggest a slot; null when the image can't be read. */
export async function suggestLogoSlot(url: string): Promise<LogoSlot | null> {
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    return slotForPixels(ctx.getImageData(0, 0, size, size).data);
  } catch {
    return null;
  }
}
