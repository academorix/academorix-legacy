/*
 * Status colours move, the brand never does (apps/academorix/docs/src/internal/standards/ui.md, "Brand colour and status
 * colours"). When an academy's brand hue sits next to a status colour (warning, danger, success,
 * info), that status colour is rotated in OKLCH to the nearest hue that keeps a clear distance
 * from the brand, inside the status's own family where possible (warning gold → orange, danger
 * red → crimson, success → green or teal, info blue → indigo). Lightness and chroma targets are
 * kept (chroma only eases to stay inside sRGB) and the contrast pairs are re-checked in light and
 * dark. Pure and deterministic: the same brand gives the same status colours on web, mobile,
 * email and PDF. Derived, never stored: only the brand colour is saved.
 */

import {
  contrastRatio,
  formatOklch,
  hueDistance,
  intoGamut,
  toHex,
  toOklch,
  type Oklch,
} from "./color";
import { autoAdjust } from "./contrast";
import { BASELINE_DECLARED } from "./baseline";
import type { ColorMode, TokenMap, TokenName } from "./tokens";

export const STATUS_NAMES = ["warning", "danger", "success", "info"] as const;
export type StatusName = (typeof STATUS_NAMES)[number];

/** A brand colour within this hue distance AND `STATUS_LIGHTNESS_DISTANCE` of a status collides. */
export const STATUS_HUE_DISTANCE = 25;
export const STATUS_LIGHTNESS_DISTANCE = 0.1;
/** The shifted hue keeps this distance (a little over the threshold, so rounding can't undo it). */
export const STATUS_SHIFT_MARGIN = 27;
/** A shifted status stays at least this far from another status colour (warning ≠ danger). */
const STATUS_APART = 15;
/** Below this chroma a colour has no meaningful hue (greys never collide). */
const ACHROMATIC = 0.04;

/** The hue range each status may move within, and the way its family leans. */
const FAMILY: Record<StatusName, { min: number; max: number; prefer: 1 | -1 }> = {
  warning: { min: 40, max: 100, prefer: -1 }, // gold → orange
  danger: { min: -20, max: 40, prefer: -1 }, // red → crimson
  success: { min: 140, max: 215, prefer: 1 }, // green ↔ teal
  info: { min: 235, max: 295, prefer: 1 }, // blue → indigo
};

/** Info has no token today; its baseline is the blue the status family reserves. */
const INFO_BASE: Record<ColorMode, Oklch> = {
  light: { l: 0.55, c: 0.15, h: 255, alpha: 1 },
  dark: { l: 0.75, c: 0.12, h: 255, alpha: 1 },
};

const tokenOf = (s: StatusName, suffix: string) => `${s}${suffix}` as TokenName;

function baseColour(s: StatusName, mode: ColorMode): Oklch {
  return s === "info" ? INFO_BASE[mode] : toOklch(BASELINE_DECLARED[mode][s]!);
}

/** Statuses a brand colour collides with (hue within 25° AND lightness within 0.10, any mode). */
export function collidingStatuses(c: Oklch): StatusName[] {
  if (c.c < ACHROMATIC) return [];
  return STATUS_NAMES.filter((s) =>
    (["light", "dark"] as const).some((mode) => {
      const b = baseColour(s, mode);
      return (
        hueDistance(c.h, b.h) < STATUS_HUE_DISTANCE &&
        Math.abs(c.l - b.l) < STATUS_LIGHTNESS_DISTANCE
      );
    }),
  );
}

export interface StatusShift {
  status: StatusName;
  /** The brand colour that collided (formatted oklch), for the note. */
  brand: string;
  /** The hue the status now uses in light and dark. */
  hue: number;
  from: Record<ColorMode, string>;
  to: Record<ColorMode, string>;
}

export interface StatusAdjustment {
  shifts: StatusShift[];
  /** Overrides for the locked status tokens, per mode (only the shifted statuses). */
  tokens: Record<ColorMode, Partial<Record<TokenName, string>>>;
}

const wrap = (h: number) => ((h % 360) + 360) % 360;

/** The hue a status moves to: nearest the baseline that clears every colliding brand hue. */
function chooseHue(s: StatusName, brandHues: readonly number[], others: readonly number[]): number {
  const h0 = (baseColour(s, "light").h + baseColour(s, "dark").h) / 2;
  const fam = FAMILY[s];
  const clears = (h: number) => brandHues.every((b) => hueDistance(h, b) >= STATUS_SHIFT_MARGIN);
  const apart = (h: number) => others.every((o) => hueDistance(h, o) >= STATUS_APART);
  const inFamily = (h: number) => h >= fam.min && h <= fam.max;
  const around: number[] = [];
  for (let d = -180; d <= 180; d++) around.push(h0 + d);
  const stages: Array<(h: number) => boolean> = [
    (h) => inFamily(h) && clears(h) && apart(h),
    (h) => inFamily(h) && clears(h),
    (h) => clears(h) && apart(h),
    (h) => clears(h),
  ];
  for (const ok of stages) {
    let best: number | null = null;
    for (const h of around) {
      if (!ok(h)) continue;
      if (best === null) {
        best = h;
        continue;
      }
      const dh = Math.abs(h - h0);
      const db = Math.abs(best - h0);
      if (dh < db - 1e-9 || (Math.abs(dh - db) < 1e-9 && Math.sign(h - h0) === fam.prefer))
        best = h;
    }
    if (best !== null) return wrap(best);
  }
  return wrap(h0);
}

/** Rotate one colour to `hue`, keeping lightness and chroma (chroma eases into sRGB). */
const rotate = (c: Oklch, hue: number): Oklch => intoGamut({ ...c, h: hue });

function shiftTokens(
  s: Exclude<StatusName, "info">,
  hue: number,
  mode: ColorMode,
): Partial<Record<TokenName, string>> {
  const base = BASELINE_DECLARED[mode];
  const fg = toOklch(base[tokenOf(s, "-foreground")]!);
  const fill = rotate(baseColour(s, mode), hue);
  // The fill must still carry its neutral foreground at 4.5:1.
  const fillOk = autoAdjust(fill, fg, 4.5);
  const soft = rotate(toOklch(base[tokenOf(s, "-soft")]!), hue);
  const softHover = rotate(toOklch(base[tokenOf(s, "-soft-hover")]!), hue);
  const softFg = rotate(toOklch(base[tokenOf(s, "-soft-foreground")]!), hue);
  const softFgOk = autoAdjust(softFg, soft, 4.5);
  return {
    [s]: formatOklch(intoGamut(fillOk.ok ? fillOk.color : fill)),
    [tokenOf(s, "-soft")]: formatOklch(soft),
    [tokenOf(s, "-soft-hover")]: formatOklch(softHover),
    [tokenOf(s, "-soft-foreground")]: formatOklch(intoGamut(softFgOk.ok ? softFgOk.color : softFg)),
  };
}

/**
 * The status colours for an academy's brand colours (primary and accent). Statuses no brand
 * colour collides with stay the baseline's. Info is reported but has no token to override.
 */
export function adjustStatusColours(brand: readonly Oklch[]): StatusAdjustment {
  const chromatic = brand.filter((b) => b.c >= ACHROMATIC);
  const hues = Object.fromEntries(STATUS_NAMES.map((s) => [s, baseColour(s, "light").h])) as Record<
    StatusName,
    number
  >;
  const tokens: StatusAdjustment["tokens"] = { light: {}, dark: {} };
  const shifts: StatusShift[] = [];
  for (const s of STATUS_NAMES) {
    const hit = chromatic.filter((b) => collidingStatuses(b).includes(s));
    if (!hit.length) continue;
    const others = STATUS_NAMES.filter((o) => o !== s).map((o) => hues[o]);
    const hue = chooseHue(
      s,
      hit.map((b) => b.h),
      others,
    );
    hues[s] = hue;
    const to = {} as Record<ColorMode, string>;
    const from = {} as Record<ColorMode, string>;
    for (const mode of ["light", "dark"] as const) {
      from[mode] = toHex(baseColour(s, mode));
      if (s === "info") {
        to[mode] = toHex(rotate(baseColour(s, mode), hue));
        continue;
      }
      const moved = shiftTokens(s, hue, mode);
      Object.assign(tokens[mode], moved);
      to[mode] = toHex(toOklch(moved[s]!));
    }
    shifts.push({
      status: s,
      brand: formatOklch(hit[0]!),
      hue: Math.round(hue * 100) / 100,
      from,
      to,
    });
  }
  return { shifts, tokens };
}

/** WCAG ratios of a status's two text pairs (tests, the Branding page tooltip). */
export function statusPairRatios(t: TokenMap, s: Exclude<StatusName, "info">) {
  const ground = toOklch(t.background);
  return {
    fill: contrastRatio(toOklch(t[`${s}-foreground`]), toOklch(t[s]), ground),
    soft: contrastRatio(toOklch(t[`${s}-soft-foreground`]), toOklch(t[`${s}-soft`]), ground),
  };
}

/** Plain colour words for a hue, for the note that tells an academy which colour a status took. */
export const COLOUR_FAMILIES = [
  "crimson",
  "red",
  "orange",
  "gold",
  "green",
  "teal",
  "blue",
  "indigo",
  "purple",
  "pink",
] as const;
export type ColourFamily = (typeof COLOUR_FAMILIES)[number];

/** Upper hue bound (degrees, exclusive) of each family from 12° upwards; crimson wraps round 0°. */
const FAMILY_BOUNDS: ReadonlyArray<readonly [ColourFamily, number]> = [
  ["red", 35],
  ["orange", 70],
  ["gold", 105],
  ["green", 165],
  ["teal", 205],
  ["blue", 265],
  ["indigo", 295],
  ["purple", 330],
  ["pink", 350],
];

export function colourFamily(hue: number): ColourFamily {
  const h = wrap(hue);
  if (h < 12 || h >= 350) return "crimson";
  return FAMILY_BOUNDS.find(([, upTo]) => h < upTo)![0];
}
