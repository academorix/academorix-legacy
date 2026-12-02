/*
 * Colour maths for email, on plain `#rrggbb` hex (email clients know nothing else): WCAG 2.x
 * relative luminance and contrast, a black-or-white pick, a shade walk, and a model of a mail
 * client's forced dark mode. Pure; shared by the brand derivation and the render tests.
 */

export const HEX = /^#[0-9a-f]{6}$/i;

type Rgb = readonly [number, number, number];

/** Three channels read off a list of numbers (the lists passed here are always three long). */
const rgb3 = (a: readonly number[]): Rgb => [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0];

const parse = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const format = (rgb: Rgb): string =>
  `#${rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb3(
    parse(hex).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The lowest contrast of `fg` against each ground. */
export const contrastOnAll = (fg: string, grounds: readonly string[]): number =>
  Math.min(...grounds.map((g) => contrast(fg, g)));

export const BLACK = "#000000";
export const WHITE = "#ffffff";

/**
 * The text colour for a ground: white or `dark`, whichever reads better. One of the two always
 * reaches 4.5:1 when `dark` is near-black, whatever the ground is.
 */
export function textOn(ground: string, dark: string = BLACK): string {
  return contrast(WHITE, ground) >= contrast(dark, ground) ? WHITE : dark;
}

/** `hex` mixed towards `to` by `t` (0 = `hex`, 1 = `to`), in sRGB. */
export function mix(hex: string, to: string, t: number): string {
  const a = parse(hex);
  const b = parse(to);
  return format(rgb3([0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t)));
}

/**
 * The nearest shade of `hex` (walking towards `to`) that passes `ok`; `to` itself when none does.
 * Twenty steps: fine enough that the colour stays the academy's own.
 */
export function shade(hex: string, to: string, ok: (candidate: string) => boolean): string {
  for (let i = 0; i <= 20; i++) {
    const candidate = mix(hex, to, i / 20);
    if (ok(candidate)) return candidate;
  }
  return to;
}

/**
 * A model of forced dark mode, for tests and for choosing colours that survive it: the client
 * flips the HSL lightness of a colour and keeps its hue and saturation. It matches what the
 * 2026-11-11 Zoho Mail report showed (white sheet to dark, white button label to dark, a
 * mid-tone button fill barely moved). It is a model, not a measured client: see apps/academorix/docs/src/internal/standards/emails.md.
 */
export function forcedDark(hex: string): string {
  const [r, g, b] = rgb3(parse(hex).map((v) => v / 255));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return format([255 * (1 - l), 255 * (1 - l), 255 * (1 - l)]);
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) / 6
      : max === g
        ? ((b - r) / d + 2) / 6
        : ((r - g) / d + 4) / 6;
  const l2 = 1 - l;
  const a = s * Math.min(l2, 1 - l2);
  // HSL to RGB, in the form that needs no hue sextant switch.
  const channel = (n: number) => {
    const k = (n + h * 12) % 12;
    return 255 * (l2 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return format([channel(0), channel(8), channel(4)]);
}
