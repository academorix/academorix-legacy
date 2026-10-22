/*
 * The two inputs of the Theming Package and their validation. Validation is shared by the
 * server (tenancy refuses an invalid save) and the Branding Page (findings beside controls).
 */

import { formatOklch, hueDistance, parseColor, toOklch, type Oklch } from "./color";
import { BASELINE_DECLARED } from "./baseline";
import type { Finding } from "./findings";
import {
  MODE_PREFERENCES,
  RADIUS_STEP_IDS,
  TEXT_SIZES,
  type ModePreference,
  type RadiusStep,
  type TextSize,
} from "./tokens";
import type { FontSet } from "../fonts";

export interface TenantThemeInput {
  /** File refs (`fil_…`) or https URLs; null = none. */
  logo: { light: string | null; dark: string | null };
  /** The browser-tab icon: a file ref (`fil_…`) or https URL; null = the product icon. */
  favicon: string | null;
  /** Hex or oklch; null → the Academorix accent. */
  primary: string | null;
  /** Hex or oklch; null → derived from primary. */
  accent: string | null;
  radius: RadiusStep;
  /** An id from the Vetted Font List; null → baseline. */
  fontId: string | null;
  defaultMode: ModePreference;
  allowUserMode: boolean;
}

export interface AppearancePreference {
  mode: ModePreference;
  /** A Colour Preset id (Product Name) or `academy`. */
  preset: string;
  textSize: TextSize;
}

export const EMPTY_TENANT_THEME: TenantThemeInput = {
  logo: { light: null, dark: null },
  favicon: null,
  primary: null,
  accent: null,
  radius: "md",
  fontId: null,
  defaultMode: "dark",
  allowUserMode: true,
};

export const DEFAULT_APPEARANCE: AppearancePreference = {
  mode: "system",
  preset: "academy",
  textSize: "md",
};

/** True when the input changes nothing about the Academorix baseline (1.6). */
export function isBaselineInput(input: TenantThemeInput | null): boolean {
  if (!input) return true;
  return (
    !input.logo.light &&
    !input.logo.dark &&
    !input.favicon &&
    !input.primary &&
    !input.accent &&
    input.radius === "md" &&
    !input.fontId
  );
}

/** The locked semantic colours an academy colour may not imitate (1.3). */
const SEMANTIC_BASES = ["danger", "success", "warning"] as const;

/** Hue within 25° AND lightness within 0.10 of a locked semantic colour → conflict. */
export const SEMANTIC_HUE_DISTANCE = 25;
export const SEMANTIC_LIGHTNESS_DISTANCE = 0.1;
/** Below this chroma a colour has no meaningful hue (greys never conflict). */
const ACHROMATIC = 0.04;

export function semanticConflict(c: Oklch): (typeof SEMANTIC_BASES)[number] | null {
  if (c.c < ACHROMATIC) return null;
  for (const mode of ["light", "dark"] as const)
    for (const name of SEMANTIC_BASES) {
      const s = toOklch(BASELINE_DECLARED[mode][name]!);
      if (
        hueDistance(c.h, s.h) < SEMANTIC_HUE_DISTANCE &&
        Math.abs(c.l - s.l) < SEMANTIC_LIGHTNESS_DISTANCE
      )
        return name;
    }
  return null;
}

const LOGO_REF = /^(fil_[A-Za-z0-9]{6,64}|https:\/\/[^\s"'<>]{4,2048})$/;

/** Normalise a colour to oklch (1.1); null when it can't be parsed or is translucent. */
export function normaliseColor(v: string | null): string | null {
  if (v === null || v.trim() === "") return null;
  const c = parseColor(v);
  if (!c || c.alpha < 1) return null;
  return formatOklch(c);
}

/** Every finding for an input (errors make it unusable). Pure; never throws. */
export function validateTenantTheme(input: TenantThemeInput, defs: { fonts: FontSet }): Finding[] {
  const out: Finding[] = [];
  for (const subject of ["primary", "accent"] as const) {
    const raw = input[subject];
    if (raw === null || raw === "") continue;
    const c = parseColor(raw);
    if (!c || c.alpha < 1) {
      out.push({
        code: "BRAND_TENANT_COLOR_INVALID",
        subject,
        severity: "error",
        actual: raw.slice(0, 40),
        resolved: false,
      });
      continue;
    }
    const conflict = semanticConflict(c);
    if (conflict)
      out.push({
        code: "BRAND_TENANT_SEMANTIC_CONFLICT",
        subject,
        severity: "error",
        expected: conflict,
        actual: formatOklch(c),
        resolved: false,
      });
  }
  if (input.fontId !== null && !defs.fonts.byId.has(input.fontId))
    out.push({
      code: "BRAND_TENANT_FONT_UNKNOWN",
      subject: "fontId",
      severity: "error",
      actual: String(input.fontId).slice(0, 40),
      resolved: false,
    });
  if (!RADIUS_STEP_IDS.includes(input.radius))
    out.push({
      code: "BRAND_TENANT_RADIUS_INVALID",
      subject: "radius",
      severity: "error",
      resolved: false,
    });
  if (!MODE_PREFERENCES.includes(input.defaultMode))
    out.push({
      code: "BRAND_TENANT_MODE_INVALID",
      subject: "defaultMode",
      severity: "error",
      resolved: false,
    });
  for (const v of [input.logo.light, input.logo.dark])
    if (v !== null && !LOGO_REF.test(v)) {
      out.push({
        code: "BRAND_TENANT_LOGO_INVALID",
        subject: "logo",
        severity: "error",
        resolved: false,
      });
      break;
    }
  if (input.favicon !== null && !LOGO_REF.test(input.favicon))
    out.push({
      code: "BRAND_TENANT_LOGO_INVALID",
      subject: "favicon",
      severity: "error",
      resolved: false,
    });
  return out;
}

/** Coerce stored / wire JSON into an input (unknown keys dropped, missing ones defaulted). */
export function readTenantTheme(raw: unknown): TenantThemeInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const logo = (r.logo ?? {}) as Record<string, unknown>;
  return {
    logo: { light: str(logo.light), dark: str(logo.dark) },
    favicon: str(r.favicon),
    primary: str(r.primary),
    accent: str(r.accent),
    radius: RADIUS_STEP_IDS.includes(r.radius as RadiusStep) ? (r.radius as RadiusStep) : "md",
    fontId: str(r.fontId),
    defaultMode: MODE_PREFERENCES.includes(r.defaultMode as ModePreference)
      ? (r.defaultMode as ModePreference)
      : EMPTY_TENANT_THEME.defaultMode,
    allowUserMode: typeof r.allowUserMode === "boolean" ? r.allowUserMode : true,
  };
}

export function readAppearance(raw: unknown): AppearancePreference | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    mode: MODE_PREFERENCES.includes(r.mode as ModePreference)
      ? (r.mode as ModePreference)
      : DEFAULT_APPEARANCE.mode,
    preset: typeof r.preset === "string" && /^[a-z]{2,24}$/.test(r.preset) ? r.preset : "academy",
    textSize: TEXT_SIZES.includes(r.textSize as TextSize)
      ? (r.textSize as TextSize)
      : DEFAULT_APPEARANCE.textSize,
  };
}

/** The mode a member actually gets: theirs, unless the academy locks it (8.8). */
export function effectiveMode(
  input: TenantThemeInput | null,
  appearance: AppearancePreference | null,
): ModePreference {
  const academy = input?.defaultMode ?? EMPTY_TENANT_THEME.defaultMode;
  if (input && !input.allowUserMode) return academy;
  return appearance?.mode ?? academy;
}
