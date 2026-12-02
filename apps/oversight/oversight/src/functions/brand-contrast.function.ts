/*
 * Contrast of a brand colour, for the brand editor's checks (design canvas, board CcBrandSetup:
 * "Words on your colour", "6.3 to 1 · words need 4.5"). WCAG 2.x relative luminance. The theme
 * engine is the one that adjusts a colour; this only measures what was entered and what the
 * engine chose, so the editor can say so in numbers.
 */

export type Rgb = readonly [number, number, number];

export const WHITE: Rgb = [255, 255, 255];

/** Words on a button need this much against the button. */
export const WORDS_MIN = 4.5;

/** `#rrggbb` as three channels; `null` for anything else. */
export function hexToRgb(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb: Rgb): string {
  return `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The ratio of two colours, 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Any CSS colour (the engine writes oklch) as three channels, through a one pixel canvas. */
export function cssToRgb(css: string): Rgb | null {
  const value = css.trim();
  if (!value || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#000";
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!];
}
