/*
 * Readable colours from an academy's brand colour (pure; scripts/site-color.test.mjs loads this
 * file directly). The brand colour is the academy's choice, so it can be anything: a dark
 * crimson is unreadable as a link on the dark background, a light yellow on the white one, and
 * white button text disappears on a pale brand. Links and buttons therefore use colours derived
 * here, each checked against WCAG contrast (4.5:1 for text).
 */

export type Rgb = readonly [number, number, number];

/** The page grounds of styles/site.css. Text must be readable on both grounds of a mode. */
export const GROUNDS = {
  light: ["#ffffff", "#f5f6f8"],
  dark: ["#0e1014", "#171a20"],
} as const;

const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [20, 22, 26]; // --foreground of the light scheme
const TEXT_CONTRAST = 4.5;

const clamp255 = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));

/** `#rgb`, `#rrggbb` (alpha digits ignored) → RGB, else null. */
function parseHex(v: string): Rgb | null {
  const m = /^#([0-9a-f]{3,8})$/i.exec(v);
  if (!m) return null;
  const h = m[1]!;
  if (h.length === 3 || h.length === 4)
    return [0, 1, 2].map((i) => parseInt(h[i]! + h[i]!, 16)) as unknown as Rgb;
  if (h.length === 6 || h.length === 8)
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as unknown as Rgb;
  return null;
}

/** `oklch(L C H)` (L as a number 0–1 or a percentage; alpha ignored) → sRGB, else null. */
function parseOklch(v: string): Rgb | null {
  const m = /^oklch\(\s*([0-9.]+%?)\s+([0-9.]+%?)\s+([0-9.+-]+)(?:deg)?\s*(?:\/.*)?\)$/i.exec(v);
  if (!m) return null;
  const num = (s: string, pct: number) =>
    s.endsWith("%") ? (parseFloat(s) / 100) * pct : parseFloat(s);
  const L = num(m[1]!, 1);
  const C = num(m[2]!, 0.4);
  const H = (parseFloat(m[3]!) * Math.PI) / 180;
  if (![L, C, H].every(Number.isFinite)) return null;
  const a = C * Math.cos(H);
  const b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  return linear.map((c) => {
    const x = Math.min(1, Math.max(0, c));
    return clamp255((x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255);
  }) as unknown as Rgb;
}

/** A brand colour (hex or `oklch()`, as `safeColor` accepts) as sRGB, else null. */
export function parseColor(raw: string | null | undefined): Rgb | null {
  const v = (raw ?? "").trim();
  return parseHex(v) ?? parseOklch(v);
}

export const toHex = (c: Rgb): string =>
  `#${c.map((v) => clamp255(v).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance. */
function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours (1 to 21). */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (c: Rgb, towards: Rgb, t: number): Rgb =>
  c.map((v, i) => v + (towards[i]! - v) * t) as unknown as Rgb;

/** The lowest contrast of `c` against every ground of a mode. */
const worst = (c: Rgb, mode: keyof typeof GROUNDS): number =>
  Math.min(...GROUNDS[mode].map((g) => contrast(c, parseHex(g)!)));

/**
 * `brand` as a text colour for a mode: unchanged when it already reads at 4.5:1 on that mode's
 * grounds, else moved towards white (dark mode) or black (light mode) in small steps until it
 * does. The hue is kept; only as much lightness changes as is needed.
 */
export function readableOn(brand: Rgb, mode: keyof typeof GROUNDS): Rgb {
  const towards: Rgb = mode === "dark" ? WHITE : [0, 0, 0];
  for (let step = 0; step <= 100; step++) {
    const c = mix(brand, towards, step / 100).map(clamp255) as unknown as Rgb;
    if (worst(c, mode) >= TEXT_CONTRAST) return c;
  }
  return towards;
}

/** The text colour for a fill: white or ink, whichever reads better on it. */
export const textOn = (fill: Rgb): Rgb =>
  contrast(WHITE, fill) >= contrast(INK, fill) ? WHITE : INK;

export interface BrandColors {
  /** Link colour on the light grounds. */
  linkLight: string;
  /** Link and button colour on the dark grounds. */
  accentDark: string;
  /** Button text on the brand colour (light mode buttons keep the brand as their fill). */
  onBrand: string;
  /** Button text on `accentDark`. */
  onAccentDark: string;
}

/** Every derived colour for a brand colour; null when the colour can't be read. */
export function brandColors(raw: string | null | undefined): BrandColors | null {
  const brand = parseColor(raw);
  if (!brand) return null;
  const accentDark = readableOn(brand, "dark");
  return {
    linkLight: toHex(readableOn(brand, "light")),
    accentDark: toHex(accentDark),
    onBrand: toHex(textOn(brand)),
    onAccentDark: toHex(textOn(accentDark)),
  };
}

// --- the redesigned site (public/v3/site.css) ---------------------------------------------------

/** The redesigned site's ink (`--v2-ink` of its light scheme): text on a light brand fill. */
export const V2_INK = "#1b1d18";

/** The redesigned site's dark grounds: page, raised page, and the black band (footer, dark tone). */
export const V2_DARK_GROUNDS = ["#0f110d", "#181b15", "#000000"] as const;

/** WCAG 1.4.11: a control's fill against what surrounds it. */
const UI_CONTRAST = 3;

/**
 * A filled brand control on the redesigned site's dark grounds (approved 2026-11-12): the brand as
 * a light fill with ink text, so a primary button keeps its weight at night instead of sinking
 * into the ground. The brand is kept when ink already reads on it at 4.5:1 (a lime or yellow
 * brand stays as it is); otherwise it moves towards white in small steps, keeping the hue, until
 * ink reads on it and the fill stands out from every dark ground at 3:1.
 */
export function lightFill(brand: Rgb): Rgb {
  const ink = parseHex(V2_INK)!;
  const grounds = V2_DARK_GROUNDS.map((g) => parseHex(g)!);
  for (let step = 0; step <= 100; step++) {
    const c = mix(brand, WHITE, step / 100).map(clamp255) as unknown as Rgb;
    if (
      contrast(ink, c) >= TEXT_CONTRAST &&
      Math.min(...grounds.map((g) => contrast(c, g))) >= UI_CONTRAST
    )
      return c;
  }
  return WHITE;
}

/** The dark-scheme fill of a redesigned site's brand controls (hex); null when unreadable. */
export function darkFill(raw: string | null | undefined): string | null {
  const brand = parseColor(raw);
  return brand ? toHex(lightFill(brand)) : null;
}
