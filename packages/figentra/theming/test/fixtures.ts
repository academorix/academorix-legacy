import {
  definePresets,
  defineFonts,
  formatOklch,
  semanticConflict,
  VENDORED_PRESETS,
  EMPTY_TENANT_THEME,
  RADIUS_STEP_IDS,
  type Oklch,
  type TenantThemeInput,
  type ThemeDefinitions,
} from "../src";

/** Test-only definitions (apps pass their own). */
export const defs: ThemeDefinitions = {
  fonts: defineFonts({
    baseline: {
      sans: '"Base Sans", system-ui',
      display: '"Base Display", system-ui',
      arabic: '"Base Arabic", system-ui',
      arabicDisplay: '"Base Arabic Display", system-ui',
    },
    fonts: [
      {
        id: "latin-only",
        label: "Latin Face",
        family: "Latin Face",
        scripts: ["latin"],
        licence: "OFL-1.1",
      },
      {
        id: "both",
        label: "Both Face",
        family: "Both Face",
        displayFamily: "Both Display",
        scripts: ["latin", "arabic", "cyrillic"],
        licence: "OFL-1.1",
      },
      {
        id: "arabic-only",
        label: "Arabic Face",
        family: "Arabic Face",
        scripts: ["arabic"],
        licence: "OFL-1.1",
      },
    ],
  }),
  presets: definePresets(VENDORED_PRESETS),
};

/** Deterministic PRNG (mulberry32) for the property tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomColor(r: () => number): Oklch {
  return { l: 0.08 + r() * 0.9, c: r() * 0.25, h: r() * 360, alpha: 1 };
}

/** A random colour that passes the semantic-separation rule. */
export function randomAllowedColor(r: () => number): string {
  for (;;) {
    const c = randomColor(r);
    if (!semanticConflict(c)) return formatOklch(c);
  }
}

export function randomInput(r: () => number): TenantThemeInput {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  return {
    ...EMPTY_TENANT_THEME,
    primary: r() < 0.9 ? randomAllowedColor(r) : null,
    accent: r() < 0.5 ? randomAllowedColor(r) : null,
    radius: pick(RADIUS_STEP_IDS),
    fontId: pick([null, "latin-only", "both", "arabic-only"]),
    logo: { light: r() < 0.5 ? "fil_abcdef123" : null, dark: r() < 0.3 ? "fil_darkxyz99" : null },
  };
}

export const PRESET_IDS = ["academy", ...VENDORED_PRESETS.map((p) => p.id)];
