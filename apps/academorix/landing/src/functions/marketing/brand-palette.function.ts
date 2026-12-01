/**
 * The brand colours as the press kit shows them (ACA-2340): each one's OKLCH value as the brand
 * tokens hold it (`@academorix/brand/tokens.css`, part 1), converted here to sRGB HEX and RGB, and
 * the contrast ratio of a pair (WCAG 2.x). The OKLCH strings are the tokens' own text
 * (`scripts/__tests__/press-kit.test.mjs` reads tokens.css and fails when one differs), so HEX matches the
 * logo files (#B5FF56, #3A7411, …) and is never typed.
 *
 * Out-of-gamut values (volt) are clipped per channel in linear sRGB, which is how the browser and
 * the logo files render them. Pure functions, no DOM: safe on the server and in tests.
 */

/** Brand token → its OKLCH value in tokens.css. `grass-volt` is `--volt-700`. */
export const BRAND_OKLCH = {
  volt: "oklch(0.92 0.209 130)",
  "grass-volt": "oklch(0.5 0.14 136)",
  night: "oklch(0.145 0.006 125)",
  graphite: "oklch(0.2 0.012 120)",
  chalk: "oklch(0.97 0.002 125)",
  paper: "oklch(0.985 0.008 120)",
  "volt-100": "oklch(0.975 0.058 128)",
  "volt-300": "oklch(0.95 0.121 129)",
  "volt-900": "oklch(0.33 0.09 138)",
} as const;

export type BrandColour = keyof typeof BRAND_OKLCH;

/** The token in tokens.css each brand colour is read from (`grass-volt` aliases `--volt-700`). */
export const BRAND_TOKEN: Record<BrandColour, string> = {
  volt: "--volt",
  "grass-volt": "--volt-700",
  night: "--night",
  graphite: "--graphite",
  chalk: "--chalk",
  paper: "--paper",
  "volt-100": "--volt-100",
  "volt-300": "--volt-300",
  "volt-900": "--volt-900",
};

export interface Oklch {
  l: number;
  c: number;
  h: number;
}

/** `"oklch(0.92 0.209 130)"` → `{ l: 0.92, c: 0.209, h: 130 }` (lightness as 0..1 or a percent). */
export function parseOklch(value: string): Oklch {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)$/i.exec(value.trim());
  if (!m) throw new Error(`not an oklch() value: ${value}`);
  const l = Number(m[1]) / (m[2] ? 100 : 1);
  return { l, c: Number(m[3]), h: Number(m[4]) };
}

/** OKLCH → linear sRGB (Björn Ottosson's OKLab matrices), unclipped. */
export function oklchToLinear({ l, c, h }: Oklch): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

const clip = (x: number) => Math.min(1, Math.max(0, x));
const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** OKLCH → 8-bit sRGB, clipped into the sRGB gamut. */
export function oklchToRgb(value: string | Oklch): [number, number, number] {
  const lin = oklchToLinear(typeof value === "string" ? parseOklch(value) : value);
  return lin.map((x) => Math.round(encode(clip(x)) * 255)) as [number, number, number];
}

/** `[181, 255, 86]` → `"#B5FF56"`. */
export function rgbToHex(rgb: readonly number[]): string {
  return `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** WCAG relative luminance of an 8-bit sRGB colour. */
export function luminance(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((n) => {
    const x = n / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio of two colours (1..21). */
export function contrast(a: readonly number[], b: readonly number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** One brand colour with every form the press kit shows. */
export interface PaletteEntry {
  key: BrandColour;
  token: string;
  oklch: Oklch;
  /** The OKLCH value as the brand file writes it, without the function ("0.92 0.209 130"). */
  oklchText: string;
  rgb: [number, number, number];
  hex: string;
}

export function paletteEntry(key: BrandColour): PaletteEntry {
  const oklch = parseOklch(BRAND_OKLCH[key]);
  const rgb = oklchToRgb(oklch);
  return {
    key,
    token: BRAND_TOKEN[key],
    oklch,
    oklchText: BRAND_OKLCH[key].replace(/^oklch\(\s*|\s*\)$/g, ""),
    rgb,
    hex: rgbToHex(rgb),
  };
}

/** The contrast of `fg` text on a `bg` ground, rounded to one decimal, and whether it passes AA (4.5:1). */
export function pairContrast(fg: BrandColour, bg: BrandColour): { ratio: number; aa: boolean } {
  const ratio = contrast(paletteEntry(fg).rgb, paletteEntry(bg).rgb);
  return { ratio: Math.round(ratio * 10) / 10, aa: ratio >= 4.5 };
}
