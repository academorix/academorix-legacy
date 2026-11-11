/*
 * Colour maths for the Theming Package: parse hex / oklch, oklch ↔ oklab ↔ sRGB, WCAG 2.2
 * relative-luminance contrast, an oklab mix (what CSS `color-mix(in oklab, …)` computes) and a
 * lightness walk. Pure, no platform APIs — the same numbers on web, native and email (2.5).
 */

/** An oklch colour. `l` 0–1, `c` ≥ 0, `h` degrees 0–360, `alpha` 0–1. */
export interface Oklch {
  l: number;
  c: number;
  h: number;
  alpha: number;
}

export const round = (n: number, d: number) => {
  const p = 10 ** d;
  return Math.round(n * p) / p;
};

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** `oklch(0.62 0.14 160)` / `oklch(62% 0.14 160 / 0.5)` / `#0e7c66` / `#0e7c6680` → Oklch, else null. */
export function parseColor(input: string): Oklch | null {
  const s = input.trim().toLowerCase();
  if (s.startsWith("#")) return hexToOklch(s);
  const m =
    /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/.exec(s);
  if (!m) return null;
  const l = Number(m[1]) / (m[2] ? 100 : 1);
  const c = Number(m[3]);
  const h = Number(m[4]);
  const a = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
  if (![l, c, h, a].every(Number.isFinite) || l > 1.0001 || a > 1.0001) return null;
  return {
    l: clamp(l, 0, 1),
    c: Math.max(0, c),
    h: ((h % 360) + 360) % 360,
    alpha: clamp(a, 0, 1),
  };
}

/** Parse or throw (for values the package itself produced). */
export function toOklch(input: string): Oklch {
  const c = parseColor(input);
  if (!c) throw new Error(`not a colour: ${input}`);
  return c;
}

/** Canonical oklch string: 4 decimals for l / c, 2 for hue, alpha only when < 1. */
export function formatOklch(c: Oklch): string {
  const base = `${round(c.l, 4)} ${round(c.c, 4)} ${round(c.h, 2)}`;
  return c.alpha < 1 ? `oklch(${base} / ${round(c.alpha, 3)})` : `oklch(${base})`;
}

// --- oklab / linear sRGB ------------------------------------------------------------------

interface Oklab {
  l: number;
  a: number;
  b: number;
  alpha: number;
}

function toOklab(c: Oklch): Oklab {
  const h = (c.h * Math.PI) / 180;
  return { l: c.l, a: c.c * Math.cos(h), b: c.c * Math.sin(h), alpha: c.alpha };
}

function fromOklab(o: Oklab): Oklch {
  const c = Math.sqrt(o.a * o.a + o.b * o.b);
  let h = (Math.atan2(o.b, o.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  // An achromatic colour keeps hue 0 (CSS powerless hue).
  return { l: o.l, c: c < 1e-6 ? 0 : c, h: c < 1e-6 ? 0 : h, alpha: o.alpha };
}

function oklabToLinear(o: Oklab): [number, number, number] {
  const l_ = o.l + 0.3963377774 * o.a + 0.2158037573 * o.b;
  const m_ = o.l - 0.1055613458 * o.a - 0.0638541728 * o.b;
  const s_ = o.l - 0.0894841775 * o.a - 1.291485548 * o.b;
  const L = l_ ** 3;
  const M = m_ ** 3;
  const S = s_ ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

function linearToOklab(r: number, g: number, b: number, alpha: number): Oklab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    alpha,
  };
}

const toGamma = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const toLinear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/** Linear sRGB, clipped to the gamut (what a display shows). */
function linearRgb(c: Oklch): [number, number, number] {
  const [r, g, b] = oklabToLinear(toOklab(c));
  return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
}

/** True when the colour is inside the sRGB gamut (so a display shows it as written). */
export function inGamut(c: Oklch): boolean {
  const eps = 1e-4;
  return oklabToLinear(toOklab(c)).every((x) => x >= -eps && x <= 1 + eps);
}

/** The colour with its chroma eased down (lightness and hue held) until it is inside sRGB. */
export function intoGamut(c: Oklch): Oklch {
  if (inGamut(c)) return c;
  let lo = 0;
  let hi = c.c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut({ ...c, c: mid })) lo = mid;
    else hi = mid;
  }
  return { ...c, c: lo };
}

/** `#rrggbb`, or `#rrggbbaa` when alpha < 1. Out-of-gamut channels are clipped. */
export function toHex(c: Oklch): string {
  const byte = (x: number) =>
    Math.round(clamp(toGamma(x), 0, 1) * 255)
      .toString(16)
      .padStart(2, "0");
  const [r, g, b] = linearRgb(c);
  const a =
    c.alpha < 1
      ? Math.round(c.alpha * 255)
          .toString(16)
          .padStart(2, "0")
      : "";
  return `#${byte(r)}${byte(g)}${byte(b)}${a}`;
}

function hexToOklch(hex: string): Oklch | null {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4)
    h = h
      .split("")
      .map((x) => x + x)
      .join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(h)) return null;
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
  const alpha = h.length === 8 ? n(6) : 1;
  return fromOklab(linearToOklab(toLinear(n(0)), toLinear(n(2)), toLinear(n(4)), alpha));
}

// --- contrast -----------------------------------------------------------------------------

/** `top` (possibly translucent) painted over an opaque `under`, in gamma space like browsers. */
export function composite(top: Oklch, under: Oklch): Oklch {
  if (top.alpha >= 1) return top;
  const t = linearRgb(top);
  const u = linearRgb(under);
  const ch = (i: 0 | 1 | 2) =>
    toLinear(toGamma(t[i]) * top.alpha + toGamma(u[i]) * (1 - top.alpha));
  return { ...fromOklab(linearToOklab(ch(0), ch(1), ch(2), 1)), alpha: 1 };
}

/** WCAG relative luminance of an opaque colour. */
export function luminance(c: Oklch): number {
  const [r, g, b] = linearRgb(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2.2 contrast ratio (1–21). A translucent background is composited over `ground`
 * (default white), and a translucent foreground over the resulting background.
 */
export function contrastRatio(fg: Oklch, bg: Oklch, ground?: Oklch): number {
  const solidBg = composite(bg, ground ?? { l: 1, c: 0, h: 0, alpha: 1 });
  const solidFg = composite(fg, solidBg);
  const a = luminance(solidFg);
  const b = luminance(solidBg);
  const [hi, lo] = a > b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}

// --- mixing and walking -----------------------------------------------------------------

/**
 * `color-mix(in oklab, a pa%, b pb%)` per CSS Color 5: percentages normalised when they sum
 * to more than 100; a sum below 100 becomes an alpha multiplier. `b` may be `"transparent"`.
 */
export function mixOklab(a: Oklch, pa: number, b: Oklch | "transparent", pb: number): Oklch {
  const sum = pa + pb;
  const wa = pa / sum;
  const wb = pb / sum;
  const alphaScale = sum < 100 ? sum / 100 : 1;
  const A = toOklab(a);
  if (b === "transparent") {
    // Mixing with transparent black in premultiplied space keeps a's colour, scales alpha.
    return fromOklab({ ...A, alpha: A.alpha * wa * alphaScale });
  }
  const B = toOklab(b);
  const alpha = A.alpha * wa + B.alpha * wb;
  const pre = (x: number, y: number) =>
    alpha === 0 ? 0 : (x * A.alpha * wa + y * B.alpha * wb) / alpha;
  return fromOklab({
    l: pre(A.l, B.l),
    a: pre(A.a, B.a),
    b: pre(A.b, B.b),
    alpha: alpha * alphaScale,
  });
}

/** Same hue and chroma, lightness set (clamped 0–1). */
export const withLightness = (c: Oklch, l: number): Oklch => ({ ...c, l: clamp(l, 0, 1) });

/** Smallest signed distance between two hues, in degrees (0–180). */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}
