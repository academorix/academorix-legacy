/*
 * computeTheme: Tenant Theme Input + Appearance Preference → Theme Output. Pure.
 *
 * Layer order (design): baseline → tenant (accent family, academy accent, tinted neutrals,
 * radius, font) → user preset (surfaces | fields | default | accent | focus | link only) →
 * locked semantics → contrast gate. Mode is resolved by the renderer from the output's
 * `light` / `dark` maps and `mode`.
 */

import { contrastRatio, formatOklch, toOklch, type Oklch } from "./color";
import { adjustStatusColours } from "./status";
import { gate } from "./contrast";
import { BASELINE_DECLARED } from "./baseline";
import {
  accentFamily,
  completeDerived,
  deriveAccent,
  enforceDarkLadder,
  focusFor,
  followFocusAndForeground,
  linkFor,
  separateFieldFill,
  tint,
  type AccentFamily,
} from "./derive";
import { ThemeInputError, type Finding } from "./findings";
import {
  effectiveMode,
  isBaselineInput,
  normaliseColor,
  validateTenantTheme,
  type AppearancePreference,
  type TenantThemeInput,
} from "./input";
import {
  PRESET_GROUPS,
  RADIUS_STEPS,
  SEMANTIC_TOKENS,
  TEXT_SCALE,
  TOKEN_GROUPS,
  TOKEN_NAMES,
  type ColorMode,
  type ModePreference,
  type TokenMap,
  type TokenName,
} from "./tokens";
import { fontStacks, type FontSet, type FontStacks } from "../fonts";
import type { PresetSet } from "../presets";

export interface ThemeOutput {
  light: TokenMap;
  dark: TokenMap;
  radius: { radius: string; fieldRadius: string };
  fonts: FontStacks;
  /** The academy's vetted font id, or null (none chosen, or not on the vetted list). The run time
   *  puts it on the root as `data-academy-font`; the stylesheet maps it to `fonts` (R1-38c). */
  fontId: string | null;
  /** 0.9375 | 1 | 1.125 | 1.25 */
  textScale: number;
  /** The mode preference this member gets (academy lock applied). */
  mode: ModePreference;
  /** Each mode's logo; `*Derived` = that mode borrows the other slot's logo (#16: render it on a
   *  tile of the background it was made for). */
  logo: { light: string | null; dark: string | null; darkDerived: boolean; lightDerived: boolean };
  /** The surface and colours the "Powered by Academorix" mark sits on (4.4), per mode. */
  poweredBy: Record<ColorMode, { background: string; foreground: string; mark: string }>;
  findings: Finding[];
  statusRequiresIconAndLabel: true;
  /** No academy colour, radius, font or user preset: the Academorix baseline. */
  isBaseline: boolean;
  /** Stable hash of everything a renderer applies (pre-paint equality, Property 7). */
  hash: string;
}

export interface ThemeDefinitions {
  fonts: FontSet;
  presets: PresetSet;
}

const MODES: readonly ColorMode[] = ["light", "dark"];
const LOCKED: ReadonlySet<TokenName> = new Set(SEMANTIC_TOKENS);

/** The baseline token set for a mode: declared values + the derived ones the brand omits. */
export function baselineTokens(mode: ColorMode): TokenMap {
  return completeDerived(BASELINE_DECLARED[mode], mode);
}

const BASELINE: Record<ColorMode, TokenMap> = {
  light: baselineTokens("light"),
  dark: baselineTokens("dark"),
};

function setFamily(t: TokenMap, prefix: "accent" | "academy-accent", f: AccentFamily) {
  t[prefix] = formatOklch(f.base);
  t[`${prefix}-foreground`] = formatOklch(f.foreground);
  t[`${prefix}-soft`] = formatOklch(f.soft);
  t[`${prefix}-soft-foreground`] = formatOklch(f.softForeground);
  if (prefix === "accent") {
    t["accent-hover"] = formatOklch(f.hover);
    t["accent-soft-hover"] = formatOklch(f.softHover);
  }
}

/**
 * A Colour Preset is a pair of palettes drawn for a white page and a dark page, and some (Cobalt)
 * ship a dark accent no brighter than their light one: a 3:1 UI colour on paper is a 2.4:1 smudge on
 * the dark ground (buttons, active edges, rings, chart lines). Two repairs, applied after the
 * preset's own groups, before the gate:
 * 1. dark mode: an accent under 3:1 on the page is lifted like an academy colour (`accentFamily`).
 * 2. no academy colour set (the Academorix baseline): the second colour (`academy-*`, `mark`, `keyline`)
 *    follows the preset, so the Academorix lime does not leak into keys, active states and charts.
 *    An academy's own second colour is tenant-owned and stays (8.3).
 */
function fitPresetToGrounds(out: Record<ColorMode, TokenMap>, baselineInput: boolean): void {
  const dark = out.dark;
  const page = toOklch(dark.background);
  if (contrastRatio(toOklch(dark.accent), page) < 3)
    setFamily(dark, "accent", accentFamily(toOklch(dark.accent), "dark"));
  if (!baselineInput) return;
  for (const mode of MODES) {
    const t = out[mode];
    t["academy-accent"] = t.accent;
    t["academy-accent-foreground"] = t["accent-foreground"];
    t["academy-accent-soft"] = t["accent-soft"];
    t["academy-accent-soft-foreground"] = t["accent-soft-foreground"];
    t.mark = formatOklch(linkFor(toOklch(t.accent), mode));
    t.keyline = t.accent;
  }
}

/** FNV-1a, hex. Deterministic across JS engines. */
export function stableHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The academy's own colours (primary, accent) as oklch; empty for the baseline. */
function brandColours(input: TenantThemeInput | null): Oklch[] {
  if (!input) return [];
  return [input.primary, input.accent].flatMap((v) => {
    const n = normaliseColor(v);
    return n ? [toOklch(n)] : [];
  });
}

export function computeTheme(
  input: TenantThemeInput | null,
  appearance: AppearancePreference | null,
  defs: ThemeDefinitions,
): ThemeOutput {
  const findings: Finding[] = [];
  const out: Record<ColorMode, TokenMap> = {
    light: { ...BASELINE.light },
    dark: { ...BASELINE.dark },
  };
  const baselineInput = isBaselineInput(input);

  if (input && !baselineInput) {
    const problems = validateTenantTheme(input, defs);
    if (problems.some((f) => f.severity === "error")) throw new ThemeInputError(problems);
    findings.push(...problems);

    const primaryRaw = normaliseColor(input.primary);
    const primary = primaryRaw ? toOklch(primaryRaw) : null;
    const accentRaw = normaliseColor(input.accent);
    const accent = accentRaw ? toOklch(accentRaw) : primary ? deriveAccent(primary) : null;
    if (!accentRaw && primary)
      findings.push({
        code: "BRAND_TENANT_LINK_DERIVED",
        subject: "accent",
        severity: "info",
        resolved: true,
      });

    for (const mode of MODES) {
      const t = out[mode];
      if (primary) {
        const fam = accentFamily(primary, mode);
        setFamily(t, "accent", fam);
        t.focus = formatOklch(focusFor(fam, mode));
        for (const g of ["surfaces", "default", "fields"] as const)
          for (const n of TOKEN_GROUPS[g]) t[n] = tint(t[n], primary);
        // The selected segment thumb is the academy's own accent-soft pair, set after the tint so
        // the surfaces' chroma limit does not wash it out (derive.ts: "the academy's own pair").
        t.segment = t["accent-soft"];
        t["segment-foreground"] = t["accent-soft-foreground"];
      }
      if (accent) {
        const fam = accentFamily(accent, mode);
        setFamily(t, "academy-accent", fam);
        t.link = formatOklch(linkFor(fam.base, mode));
        t.mark = t.link;
        t.keyline = formatOklch(fam.base);
      }
    }
  }

  // User preset: colours only, its own groups only (8.3); `academy` is the identity (8.4).
  const presetId = appearance?.preset ?? "academy";
  const preset = presetId === "academy" ? undefined : defs.presets.byId.get(presetId);
  if (preset) {
    for (const mode of MODES)
      for (const g of PRESET_GROUPS)
        for (const n of TOKEN_GROUPS[g]) {
          const v = preset[mode][n];
          if (v !== undefined) out[mode][n] = v;
        }
    fitPresetToGrounds(out, baselineInput);
  }

  // Locked semantics, always the baseline's (2.3), a distinct field fill and a real edge, then the gate
  // (3.1–3.3, 8.9).
  // A status colour near the academy's brand hue moves away from it (status.ts); the brand never does.
  const status = adjustStatusColours(brandColours(input));
  for (const mode of MODES) {
    if (mode === "dark") enforceDarkLadder(out[mode]);
    separateFieldFill(out[mode], mode);
    for (const n of SEMANTIC_TOKENS) out[mode][n] = BASELINE[mode][n];
    Object.assign(out[mode], status.tokens[mode]);
    // Amber text follows the warning colour when a brand pushes it to another hue.
    out[mode]["warning-text"] =
      mode === "light" ? out[mode]["warning-soft-foreground"] : out[mode].warning;
    findings.push(...gate(out[mode], BASELINE[mode], mode, LOCKED));
    // The gate may have moved `focus`: the edge on focus is the focus colour that came out.
    followFocusAndForeground(out[mode]);
  }

  const radius = { ...RADIUS_STEPS[input?.radius ?? "md"] };
  const fontId = input?.fontId && defs.fonts.byId.has(input.fontId) ? input.fontId : null;
  const fonts = fontStacks(defs.fonts, fontId);
  const textScale = TEXT_SCALE[appearance?.textSize ?? "md"];
  const logoLight = input?.logo.light ?? null;
  const logoDark = input?.logo.dark ?? null;
  const logo = {
    light: logoLight ?? logoDark,
    dark: logoDark ?? logoLight,
    darkDerived: !logoDark && !!logoLight,
    lightDerived: !logoLight && !!logoDark,
  };
  const mode = effectiveMode(input, appearance);
  const poweredBy = {
    light: {
      background: BASELINE.light["surface-secondary"],
      foreground: BASELINE.light.foreground,
      mark: BASELINE.light.link,
    },
    dark: {
      background: BASELINE.dark["surface-secondary"],
      foreground: BASELINE.dark.foreground,
      mark: BASELINE.dark.link,
    },
  };
  const isBaseline = baselineInput && !preset;
  const hash = stableHash(
    JSON.stringify([
      TOKEN_NAMES.map((n) => out.light[n]),
      TOKEN_NAMES.map((n) => out.dark[n]),
      radius,
      fonts,
      fontId,
      textScale,
      mode,
      isBaseline,
    ]),
  );
  return {
    light: out.light,
    dark: out.dark,
    radius,
    fonts,
    fontId,
    textScale,
    mode,
    logo,
    poweredBy,
    findings,
    statusRequiresIconAndLabel: true,
    isBaseline,
    hash,
  };
}

/** Validation + compute that never throws: an invalid input yields the baseline + its findings. */
export function previewTheme(
  input: TenantThemeInput | null,
  appearance: AppearancePreference | null,
  defs: ThemeDefinitions,
): ThemeOutput {
  try {
    return computeTheme(input, appearance, defs);
  } catch (e) {
    if (!(e instanceof ThemeInputError)) throw e;
    const base = computeTheme(null, appearance, defs);
    return { ...base, findings: [...e.findings, ...base.findings] };
  }
}
