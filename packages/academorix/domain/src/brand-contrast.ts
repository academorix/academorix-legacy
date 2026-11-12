/**
 * Lettering on an academy's own brand colour. An academy picks any colour; the initial or crest
 * letter drawn on it is brand black or white, whichever reads better (WCAG 2.x contrast ratio).
 * One helper for the console, mobile and anywhere else a mark is drawn.
 */

export const MARK_INK_DARK = "#080906";
export const MARK_INK_LIGHT = "#FFFFFF";

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function channels(hex: string): [number, number, number] | null {
  const m = HEX.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance of a `#rgb` / `#rrggbb` colour, or null when it is not one. */
export function relativeLuminance(hex: string): number | null {
  const rgb = channels(hex);
  if (!rgb) return null;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

/** WCAG contrast ratio (1 to 21) between two hex colours; 1 when either is not a hex colour. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return 1;
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Brand black or white, whichever has the higher contrast on `background`. White if unparseable. */
export function markInk(background: string | null | undefined): string {
  if (!background) return MARK_INK_LIGHT;
  const dark = contrastRatio(background, MARK_INK_DARK);
  const light = contrastRatio(background, MARK_INK_LIGHT);
  if (relativeLuminance(background) === null) return MARK_INK_LIGHT;
  return dark > light ? MARK_INK_DARK : MARK_INK_LIGHT;
}
