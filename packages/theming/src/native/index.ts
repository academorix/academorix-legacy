/*
 * @academorix/theming/native — the React Native renderer, platform-free: it maps a Theme Output
 * to Uniwind runtime variables (hex: React Native has no oklch / color-mix) and applies them
 * through an injected `updateCSSVariables` (Uniwind ≥ 1.1, `Uniwind.updateCSSVariables`).
 * The app owns the React side (provider, Reanimated crossfade, storage).
 */

import { NATIVE_COLOR_ROLES } from "../core/baseline.generated";
import { parseColor, toHex } from "../core/color";
import type { ThemeOutput } from "../core/compute";
import { RuntimeApplyError } from "../core/findings";
import type { ColorMode, ModePreference } from "../core/tokens";

/** Tailwind's default type scale in px (rem 16) — scaled by the member's text size (8.5). */
export const NATIVE_TEXT_SIZES = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
  "4xl": 36,
  "5xl": 48,
  "6xl": 60,
} as const;

const remToPx = (v: string): number =>
  v.endsWith("rem")
    ? Number(v.slice(0, -3)) * 16
    : v.endsWith("px")
      ? Number(v.slice(0, -2))
      : Number(v);

export type NativeVars = Record<string, string | number>;

/** Every variable for one mode. Throws RuntimeApplyError (token names only) on a bad value. */
export function toNativeVariables(output: ThemeOutput, mode: ColorMode): NativeVars {
  const vars: NativeVars = {};
  const bad: string[] = [];
  for (const role of NATIVE_COLOR_ROLES) {
    const raw = output[mode][role];
    const c = typeof raw === "string" ? parseColor(raw) : null;
    if (!c) bad.push(role);
    else vars[`--color-${role}`] = toHex(c);
  }
  const radius = remToPx(output.radius.radius);
  const field = remToPx(output.radius.fieldRadius);
  if (!Number.isFinite(radius) || !Number.isFinite(field)) bad.push("radius");
  vars["--radius"] = radius;
  vars["--field-radius"] = field;
  if (!(output.textScale > 0)) bad.push("textScale");
  for (const [k, px] of Object.entries(NATIVE_TEXT_SIZES))
    vars[`--text-${k}`] = Math.round(px * output.textScale * 100) / 100;
  if (bad.length) throw new RuntimeApplyError(bad);
  return vars;
}

export interface UniwindLike {
  updateCSSVariables(theme: string, variables: Record<string, string | number>): void;
  setTheme(theme: string): void;
}

/**
 * Apply both modes and the mode preference. Variables are computed for BOTH modes before
 * anything is set, so a bad output changes nothing (6.5: keep the previous theme).
 */
export function applyNativeTheme(uniwind: UniwindLike, output: ThemeOutput): void {
  const light = toNativeVariables(output, "light");
  const dark = toNativeVariables(output, "dark");
  uniwind.updateCSSVariables("light", light);
  uniwind.updateCSSVariables("dark", dark);
  uniwind.setTheme(output.mode);
}

export type { ModePreference };
