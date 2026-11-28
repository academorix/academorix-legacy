/*
 * computeTheme: Tenant Theme Input + Appearance Preference → Theme Output. Pure.
 *
 * Layer order (design): baseline → tenant (the accent's family, focus, link, mark and keyline; the
 * main colour's tinted neutrals, academy family and band; radius, font) → chart accent (the
 * academy's accent, kept) → user preset (accent | focus | link only, ACA-2372) → locked semantics →
 * contrast gate. Mode is resolved by the renderer from the output's
 * `light` / `dark` maps and `mode`.
 */

import { contrastRatio, formatOklch, toOklch, type Oklch } from "./color";
import { adjustStatusColours } from "./status";
import { autoAdjust, gate } from "./contrast";
import { BASELINE_DECLARED } from "./baseline";
import {
  accentFamily,
  bandFor,
  completeDerived,
  enforceDarkLadder,
  focusFor,
  followFocusAndForeground,
  keylineFor,
  linkFor,
  separateFieldFill,
  keepNeutral,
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
  type TokenGroup,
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
/** The neutral groups the main colour tints with its hue (grounds, surfaces, edges, fields). */
const TINTED_GROUPS: readonly TokenGroup[] = ["surfaces", "default", "fields"];
const LOCKED: ReadonlySet<TokenName> = new Set(SEMANTIC_TOKENS);
/** Tokens in the neutral groups that carry the accent, so the neutral band leaves them alone. */
const NOT_NEUTRAL: ReadonlySet<TokenName> = new Set<TokenName>([
  "field-border-focus",
  "segment",
  "segment-foreground",
]);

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
 * A Colour Preset is a pair of palettes drawn for a white page and a dark page; a person's preset
 * recolours their accent surfaces only (ACA-2372): the academy's second colour (`academy-*`,
 * `mark`, `keyline`), the chart accent and the status colours are never the preset's. Two repairs,
 * before the gate:
 * 1. dark mode: some presets (Cobalt) ship a dark accent no brighter than their light one, a 2.4:1
 *    smudge on the dark ground (switches, buttons, rings); under 3:1 it is lifted like an academy
 *    colour (`accentFamily`). In light the accent is a fill like Volt (ui.md 4 "Readable accent"):
 *    text and edges use `mark` and `link`.
 * 2. both modes: the text on the accent holds 4.5:1. When the preset's own text colour falls just
 *    short (Indigo's white, 4.49:1), the accent moves the few steps needed, rather than the gate
 *    putting back the baseline text (3.9:1).
 */
function fitPresetToGrounds(out: Record<ColorMode, TokenMap>): void {
  const dark = out.dark;
  if (contrastRatio(toOklch(dark.accent), toOklch(dark.background)) < 3)
    setFamily(dark, "accent", accentFamily(toOklch(dark.accent), "dark"));
  for (const mode of MODES) {
    const t = out[mode];
    const page = toOklch(t.background);
    const text = toOklch(t["accent-foreground"]);
    const fill = autoAdjust(toOklch(t.accent), text, 4.5, page);
    if (fill.ok && fill.moved > 0) t.accent = formatOklch(fill.color);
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

    // Colour roles (CTO 28 Nov, FIG-88): the ACCENT drives `accent` (primary buttons, the current
    // page, focus and selected marks) with its readable forms `link`, `mark` and `keyline`; the MAIN
    // colour drives the academy's brand surfaces (the tinted neutrals, its own `academy-accent` family
    // and the band behind its name) and never a button. With no accent given, the accent role falls
    // back to the main colour, so a one-colour academy keeps its colour on its buttons.
    const primaryRaw = normaliseColor(input.primary);
    const primary = primaryRaw ? toOklch(primaryRaw) : null;
    const accentRaw = normaliseColor(input.accent);
    const accent = accentRaw ? toOklch(accentRaw) : primary;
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
        for (const g of TINTED_GROUPS) for (const n of TOKEN_GROUPS[g]) t[n] = tint(t[n], primary);
        setFamily(t, "academy-accent", accentFamily(primary, mode));
        const band = bandFor(primary, {
          band: toOklch(BASELINE[mode].band),
          foreground: toOklch(BASELINE[mode]["band-foreground"]),
        });
        t.band = formatOklch(band.band);
        t["band-foreground"] = formatOklch(band.foreground);
      }
      if (accent) {
        const fam = accentFamily(accent, mode);
        setFamily(t, "accent", fam);
        t.focus = formatOklch(focusFor(fam, mode));
        // The selected segment thumb is the accent's own soft pair, set after the main colour's tint
        // so the surfaces' chroma limit does not wash it out (derive.ts: "the academy's own pair").
        t.segment = t["accent-soft"];
        t["segment-foreground"] = t["accent-soft-foreground"];
        t.link = formatOklch(linkFor(fam.base, mode));
        t.mark = t.link;
        t.keyline = formatOklch(keylineFor(accent, mode));
      }
    }
  }

  // Chart series follow the academy's accent (or the baseline's), never a person's preset (ACA-2372).
  for (const mode of MODES) out[mode]["chart-accent"] = out[mode].accent;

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
    fitPresetToGrounds(out);
  }

  // The neutral band: whatever an academy's tint or a preset put on the grounds, surfaces, edges and
  // fields, none is red to pink and none is more than a whisper of chroma (derive.ts `keepNeutral`).
  // Three tokens in those groups are not neutrals and keep their colour: the focus edge (the accent's
  // ring) and the selected segment pair (ui.md "Selected / current", C2/C3: the accent-soft fill).
  for (const mode of MODES)
    for (const g of ["surfaces", "default", "fields"] as const)
      for (const n of TOKEN_GROUPS[g])
        if (!NOT_NEUTRAL.has(n)) out[mode][n] = keepNeutral(out[mode][n], BASELINE[mode][n]);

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
