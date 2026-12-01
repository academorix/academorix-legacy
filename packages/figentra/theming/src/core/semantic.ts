/*
 * THE single source of truth for the semantic theme tokens (light + dark) of every Academorix
 * surface — console and landing (HeroUI v3 CSS variables) and mobile (Uniwind + HeroUI Native).
 *
 *   semantic.ts ──► computeTheme() baseline (tenant themes and presets layer on top)
 *              ├──► assets/css/theme.css   (web: :root/.light + .dark blocks)   ← scripts/build.ts
 *              └──► assets/css/native.css  (Uniwind: @variant light / dark)      ← scripts/build.ts
 *
 * The drift test (test/semantic.drift.test.ts) fails when either CSS file is stale. Colours are
 * oklch, derived from the brand primitives below (themselves the brand kit's hex values:
 * volt #B5FF56, graphite #151711, paper #F9FBF5, night #090B08); the same test pins the
 * primitives to @academorix/brand/tokens.css.
 *
 * Fields carry a real edge colour in both modes (`field-border`, `-hover`, `-focus`, 3:1 against
 * the page and the fill). Every theme draws it 1 px wide (C4). In assets/css/theme.css and assets/css/native.css
 * (the landing, the academy sites, the app) the fill is also visibly distinct from both the page
 * (`background`) and a card (`surface`), ΔL ≥ 0.06. assets/css/roles.css (console and Ops only) sets the
 * fill to `var(--surface)` (FIELD_LOOK), so there the edge does the work and an academy's field
 * follows its own surface. Radius roles live below (RADIUS_ROLES): see
 * cbc6fc6270:docs/plans/radius-and-field-unification.md.
 */

import { contrastRatio, formatOklch, mixOklab, toOklch } from "./color";
import type { ColorMode, TokenName } from "./tokens";

/** Brand primitives (oklch of the brand kit's hex values). */
export const BRAND_PRIMITIVES = {
  volt: "oklch(0.92 0.209 130)",
  amber: "oklch(0.83 0.15 82)",
  "volt-700": "oklch(0.5 0.14 136)",
  "volt-900": "oklch(0.33 0.09 138)",
  ink: "oklch(0.135 0.006 125)",
  paper: "oklch(0.985 0.008 120)",
  night: "oklch(0.145 0.006 125)",
  chalk: "oklch(0.97 0.002 125)",
  graphite: "oklch(0.2 0.012 120)",
  white: "oklch(1 0 0)",
} as const;

const P = BRAND_PRIMITIVES;
/** Borderless: a fully transparent colour every renderer can parse (hex `#00000000` on native). */
export const TRANSPARENT = "oklch(0 0 0 / 0)";

/**
 * Base radius: controls 8 px, fields 12 px (HeroUI's field = radius × 1.5). Feeds assets/css/theme.css and
 * assets/css/native.css only (the landing and the app keep these in release 1); the console and Ops get
 * RADIUS_ROLES from assets/css/roles.css instead.
 */
export const BASE_RADIUS = { radius: "0.5rem", fieldRadius: "0.75rem" } as const;

/**
 * The four corner roles of the console and Ops (assets/css/roles.css). A mark is 2 px, a control 4 px,
 * a surface 6 px, a pill full. `control` is HeroUI's `--radius`; `--field-radius` follows it.
 */
export const RADIUS_ROLES = {
  mark: "2px",
  control: "0.25rem",
  surface: "6px",
  pill: "9999px",
} as const;

/** Where an avatar keeps its own shape: a rounded square at 27 percent (ui.md, "Avatars"). */
export const AVATAR_RADIUS = "27%";

/**
 * The one field look of assets/css/roles.css, both modes: a 1 px edge, and the fill is the card's own
 * colour (`--surface`: white in light, the dark surface in dark; an academy's tinted surface in
 * its own look). The run time never writes `field-background` (src/core/web/vars.ts), so this wins;
 * the edge colours are still written by the run time.
 */
export const FIELD_LOOK = {
  "field-border-width": "1px",
  "field-background": "var(--surface)",
} as const;

/** Every semantic token, per mode. Derived tokens not listed here come from `completeDerived`. */
export const SEMANTIC_TOKENS_BY_MODE: Record<ColorMode, Partial<Record<TokenName, string>>> = {
  light: {
    background: P.paper,
    foreground: P.graphite,
    surface: P.white,
    "surface-foreground": P.graphite,
    "surface-secondary": "oklch(0.955 0.008 120)",
    "surface-secondary-foreground": P.graphite,
    "surface-tertiary": "oklch(0.925 0.008 120)",
    "surface-tertiary-foreground": P.graphite,
    overlay: P.white,
    "overlay-foreground": P.graphite,
    muted: "oklch(0.46 0.012 120)",
    border: "oklch(0.87 0.008 120)",
    separator: "oklch(0.92 0.008 120)",
    // C2/C3 (theme layer item 26): the selected thumb is lit and flat, the accent-soft pair.
    segment: "oklch(0.95 0.08 130)",
    "segment-foreground": P["volt-900"],
    // THEME-S (lead, 19 Nov): the lit thumb is 1.12:1 on its track, so it carries one edge: 3.38:1 on the track.
    "segment-edge": "oklch(0.58 0.008 120)",
    default: "oklch(0.93 0.008 120)",
    "default-foreground": P.graphite,
    // Where the edge is 0 px (landing, app): a filled field, 0.065 below paper, 0.08 below a white card.
    "field-background": "oklch(0.92 0.01 120)",
    "field-foreground": P.graphite,
    "field-placeholder": "oklch(0.47 0.01 120)",
    // The edge: the brand kit's own value (3:1 on the page and on the fill), the foreground on
    // hover, the focus colour on focus.
    "field-border": "oklch(0.58 0.008 120)",
    "field-border-hover": P.graphite,
    "field-border-focus": P["volt-700"],
    accent: P.volt,
    // The academy's accent for chart series (ACA-2372): a person's colour preset never moves it.
    "chart-accent": P.volt,
    "accent-foreground": P.graphite,
    "accent-soft": "oklch(0.95 0.08 130)",
    "accent-soft-foreground": P["volt-900"],
    // Volt is too faint on paper for a ring or a link: the deep volt (grass) carries both.
    focus: P["volt-700"],
    link: P["volt-700"],
    mark: P["volt-700"],
    keyline: P.graphite,
    success: "oklch(0.37 0.067 180)",
    "success-foreground": P.white,
    "success-soft": "oklch(0.95 0.03 180)",
    // Soft hover (theming.md finding 10): a step stronger than the soft fill, same hue.
    "success-soft-hover": "oklch(0.92 0.038 180)",
    "success-soft-foreground": "oklch(0.41 0.085 180)",
    warning: "oklch(0.645 0.148 62)",
    "warning-foreground": P.graphite,
    "warning-soft": "oklch(0.95 0.042 65)",
    "warning-soft-hover": "oklch(0.92 0.053 65)",
    "warning-soft-foreground": "oklch(0.43 0.119 65)",
    // Amber as text, an icon or a count's digits on Paper: warning itself is 3.4:1 there, so light
    // takes the deep amber (the soft foreground). R1-22; apps/academorix/help/src/internal/standards/theming.md section 4.
    "warning-text": "oklch(0.43 0.119 65)",
    danger: "oklch(0.53 0.2 25)",
    "danger-foreground": P.white,
    "danger-soft": "oklch(0.95 0.045 25)",
    "danger-soft-hover": "oklch(0.92 0.056 25)",
    "danger-soft-foreground": "oklch(0.43 0.13 25)",
    backdrop: "oklch(0.135 0.006 125 / 0.4)",
  },
  dark: {
    background: P.night,
    foreground: P.chalk,
    // Brand Definition 1.1 (R1-21): Night stays; the surfaces on it are lifted so a card, a raised
    // row and a dialog read as three steps (plan 14.4). Chroma 0.008, hue 125.
    surface: "oklch(0.215 0.008 125)",
    "surface-foreground": P.chalk,
    "surface-secondary": "oklch(0.255 0.008 125)",
    "surface-secondary-foreground": P.chalk,
    "surface-tertiary": "oklch(0.295 0.008 125)",
    "surface-tertiary-foreground": P.chalk,
    overlay: "oklch(0.235 0.008 125)",
    "overlay-foreground": P.chalk,
    // The canvas value: muted text on a hover or selected row stays at 4.5:1 on the lifted surface.
    muted: "oklch(0.76 0.005 125)",
    border: "oklch(0.39 0.008 125)",
    separator: "oklch(0.3 0.008 125)",
    // Equal to surface-tertiary, as before.
    // Item 26: was surface-tertiary (about 1.09:1 against its track); now the accent-soft pair.
    segment: "oklch(0.3 0.07 130)",
    "segment-foreground": P.chalk,
    // THEME-S: the thumb is 1.02:1 on its track (field-background 0.3); its edge is 3.18:1.
    "segment-edge": "oklch(0.58 0.006 125)",
    // Stays above surface-tertiary (0.295); the canvas draws 0.32.
    default: "oklch(0.32 0.008 125)",
    "default-foreground": P.chalk,
    // Where the edge is 0 px (landing, app): a filled field, 0.155 above night, 0.085 above a card.
    "field-background": "oklch(0.3 0.008 125)",
    "field-foreground": P.chalk,
    "field-placeholder": "oklch(0.7 0.005 125)",
    // The canvas value: 3:1 on Night, on the 0.215 surface and on the 0.30 fill the landing uses.
    "field-border": "oklch(0.58 0.006 125)",
    "field-border-hover": P.chalk,
    "field-border-focus": P.volt,
    accent: P.volt,
    "chart-accent": P.volt,
    "accent-foreground": P.ink,
    "accent-soft": "oklch(0.3 0.07 130)",
    "accent-soft-foreground": P.chalk,
    focus: P.volt,
    link: P.volt,
    mark: P.volt,
    // The main action's dark edge: a volt ring on a volt key draws nothing (mobile C list, landing OK).
    keyline: "oklch(0.52 0.15 134)",
    success: "oklch(0.74 0.13 178)",
    "success-foreground": P.ink,
    "success-soft": "oklch(0.3 0.05 178)",
    "success-soft-hover": "oklch(0.34 0.06 178)",
    "success-soft-foreground": P.chalk,
    warning: "oklch(0.82 0.13 70)",
    "warning-foreground": P.ink,
    "warning-soft": "oklch(0.3 0.05 70)",
    "warning-soft-hover": "oklch(0.34 0.06 70)",
    "warning-soft-foreground": P.chalk,
    // On a dark ground the warning colour itself reads (6:1 or better).
    "warning-text": "oklch(0.82 0.13 70)",
    danger: "oklch(0.7 0.19 25)",
    "danger-foreground": P.ink,
    "danger-soft": "oklch(0.3 0.05 25)",
    "danger-soft-hover": "oklch(0.34 0.06 25)",
    "danger-soft-foreground": P.chalk,
    backdrop: "oklch(0.08 0.004 125 / 0.6)",
  },
};

/**
 * Surface and overlay shadows that are drawn as a 1 px ring, in dark (assets/css/theme.css only). They
 * follow the lifted ladder through `--separator` and `--border`, so an academy's tint follows too.
 * Light keeps the brand file's shadows (unchanged).
 */
export const DARK_SHADOWS = {
  "surface-shadow": "0 0 0 1px var(--separator)",
  "overlay-shadow": "0 0 0 1px var(--border), 0 16px 32px -8px oklch(0 0 0 / 0.55)",
} as const;

/**
 * The glass of the floating tier (apps/academorix/help/src/internal/standards/ui.md 5e "Glass, on the floating tier only"): one recipe per
 * mode, drawn only by the `glass` utility (assets/css/roles.css; assets/css/native.css for Uniwind). `ground` is mixed with
 * transparent at `mix` percent under a `blur` and a `saturate`; `hi` is the percent of Chalk in the 1 px inner
 * highlight; `edge` is the hairline. Light reads the live ground and separator, so an academy's colours carry
 * through; dark is Night by name, so a bar over a Night section is one surface with it.
 */
export interface GlassRecipe {
  /** The ground mixed in: the live `background` token, or Night by name. */
  ground: "background" | "night";
  /** Percent of the ground in the bar; the rest is transparent. */
  mix: number;
  blur: string;
  saturate: string;
  /** Percent of Chalk in the 1 px inner highlight; the rest is transparent. */
  hi: number;
  /** The hairline: the live `separator` token, or this percent of Chalk in Night. */
  edge: "separator" | { chalkInNight: number };
  /**
   * The text colours on glass (`--glass-<token>`, put in place of `--<token>` by the utility): for
   * each, this percent of the live token, the rest the live `foreground`. Light needs them: on a light
   * bar with black passing under it the page's muted falls to 3.4:1, danger to 2.8:1 and link to
   * 2.8:1, so each is drawn nearer the foreground until it reads at 4.5:1 over white, black, Ink and
   * Volt. Dark keeps every token as it is (100).
   */
  text: Record<GlassTextToken, number>;
}

/**
 * The text colours a glass part draws other than the foreground (which holds on its own): muted text
 * (`text-muted`, HeroUI's descriptions and breadcrumbs), danger (`text-danger`, a danger menu row or
 * an alert), and link (`text-link`, the current breadcrumb in the top bar). The utility puts
 * `--glass-<token>` in place of each, so anything inside a glass part reads the glass's value.
 */
export const GLASS_TEXT_TOKENS = ["muted", "danger", "link"] as const;
export type GlassTextToken = (typeof GLASS_TEXT_TOKENS)[number];

export const GLASS: Record<ColorMode, GlassRecipe> = {
  light: {
    ground: "background",
    mix: 72,
    blur: "20px",
    saturate: "1.6",
    hi: 70,
    edge: "separator",
    text: { muted: 70, danger: 60, link: 60 },
  },
  dark: {
    ground: "night",
    mix: 88,
    blur: "24px",
    saturate: "1.5",
    hi: 5,
    edge: { chalkInNight: 8 },
    text: { muted: 100, danger: 100, link: 100 },
  },
};

/** The glass variables both theme files carry in both modes (apps/academorix/help/src/internal/standards/theming.md section 4). */
export const GLASS_VARIABLE_NAMES = [
  "glass-ground",
  "glass-mix",
  "glass-blur",
  "glass-saturate",
  "glass-hi",
  "glass-edge",
  "glass-muted",
  "glass-danger",
  "glass-link",
] as const;

/** Non-colour variables every web/native theme block also carries (one even 1 px edge, C4: assets/css/theme.css, assets/css/native.css). */
export const FIELD_CHROME = {
  "field-border-width": "1px",
  "field-shadow": "0 0 0 0 transparent inset",
} as const;

/**
 * Row states of tables, lists and menus (R1-38b). Calculated from the live `foreground`, `accent` and
 * `surface`, so an academy's colours carry through: hover is the foreground over the card, selected
 * the accent over it (Volt is nearly as light as white, so its chroma carries the selection).
 * Percentages of the mixed-in colour, in oklab. Web writes the `color-mix`; mobile gets the written
 * result for the baseline (assets/css/native.css). `surface-row-hover` is ours: `--surface-hover` is HeroUI's
 * own (8 percent) and stays HeroUI's. Gated in test/status-contrast.test.ts.
 */
export const ROW_STATES = {
  light: { hover: 6, selected: 28 },
  dark: { hover: 9, selected: 24 },
} as const satisfies Record<ColorMode, { hover: number; selected: number }>;

/** Text on a selected row must still read at this ratio (body and muted text, WCAG AA). */
const ROW_SELECTED_TEXT_MIN = 4.5;
/** The smallest selected mix an academy's colour is reduced to; below it the tint stops reading. */
export const ROW_SELECTED_FLOOR = 10;

/**
 * The per-academy selected-row mix (CN-1d, ruled by the lead on 19 Nov 2026). The baseline Volt
 * keeps `ROW_STATES[mode].selected`; an academy's own accent can be far darker (a deep crimson at
 * 28 percent left muted text at 3.60:1 on white), so the mix is reduced, one point at a time, to the
 * largest share that keeps the foreground and muted text at 4.5:1 on the row, never below
 * `ROW_SELECTED_FLOOR`. Takes the theme's own tokens for the mode (after the academy's tint).
 */
export function rowSelectedMix(
  t: Readonly<Record<"accent" | "surface" | "foreground" | "muted", string>>,
  mode: ColorMode,
): number {
  const accent = toOklch(t.accent);
  const surface = toOklch(t.surface);
  const fg = toOklch(t.foreground);
  const muted = toOklch(t.muted);
  for (let pct = ROW_STATES[mode].selected; pct > ROW_SELECTED_FLOOR; pct--) {
    const row = mixOklab(accent, pct, surface, 100 - pct);
    if (
      contrastRatio(fg, row) >= ROW_SELECTED_TEXT_MIN &&
      contrastRatio(muted, row) >= ROW_SELECTED_TEXT_MIN
    )
      return pct;
  }
  return ROW_SELECTED_FLOOR;
}

/** The selected-row colour for a theme's tokens, written (the web runtime sets it inline). */
export function rowSelectedColour(
  t: Readonly<Record<"accent" | "surface" | "foreground" | "muted", string>>,
  mode: ColorMode,
): string {
  const pct = rowSelectedMix(t, mode);
  return formatOklch(mixOklab(toOklch(t.accent), pct, toOklch(t.surface), 100 - pct));
}

/** Amber deepened to 0.64 lightness for the light settings accents: 3.40:1 on paper (ACA-957). */
const SETTINGS_AMBER_LIGHT = "oklch(0.64 0.15 82)";

/**
 * Colours of ours that are not part of a Theme Output, so an academy's colours never move them:
 * the product mark (the Academorix brand, never the academy's), the settings page accents and the
 * certificate print colours. Same names on web (assets/css/theme.css) and mobile (assets/css/native.css). The
 * print colours are a document's, the same in light and dark (spec 051 D15).
 */
export const ROLE_COLOURS: Record<ColorMode, Record<string, string>> = {
  light: {
    "brand-mark": P["volt-700"],
    "certificate-gold": "#c9a227",
    "certificate-silver": "#9aa4ad",
    "certificate-bronze": "#b87333",
    "certificate-navy": "#1f3a5f",
    // Settings accents mark a page hero (an edge or a glyph), a UI component: 3:1 on paper (WCAG
    // 1.4.11). Volt is 1.21:1 and amber 1.71:1 there, so light takes volt-700 (5.70:1) for the
    // account accent and amber at 0.64 lightness (3.40:1, hue and chroma held) for money and
    // safety. Lead's ruling, 19 Nov 2026 (ACA-957, CN-1b). Dark keeps volt and amber.
    "settings-accent-account": P["volt-700"],
    "settings-accent-people": P["volt-700"],
    "settings-accent-money": SETTINGS_AMBER_LIGHT,
    "settings-accent-communication": P.ink,
    "settings-accent-safety": SETTINGS_AMBER_LIGHT,
    "settings-accent-data": P.graphite,
  },
  dark: {
    "brand-mark": P.volt,
    "certificate-gold": "#c9a227",
    "certificate-silver": "#9aa4ad",
    "certificate-bronze": "#b87333",
    "certificate-navy": "#1f3a5f",
    "settings-accent-account": P.volt,
    "settings-accent-people": P["volt-700"],
    "settings-accent-money": P.amber,
    // Ink and graphite vanish on a dark surface.
    "settings-accent-communication": P.chalk,
    "settings-accent-safety": P.amber,
    "settings-accent-data": P.chalk,
  },
};

/** Names of the variables above and of the row states, for the contract and drift tests. */
export const EXTRA_COLOUR_NAMES = [
  "surface-selected",
  "surface-row-hover",
  ...Object.keys(ROLE_COLOURS.light),
] as const;

/**
 * The three densities (spec 051 D14), one token set read through `<html data-density>`: comfortable
 * is the default (`:root`), compact and dense override it. Not colours, so web only (assets/css/roles.css).
 * Mirrors DENSITY_TOKENS in apps/academorix/console/src/components/platform/density-tokens.ts
 * (apps/academorix/console/scripts/__tests__/density-tokens.test.mjs keeps them in step).
 */
export const DENSITY_LEVELS = {
  comfortable: {
    "density-stack": "1rem",
    "density-control-h": "2.5rem",
    "density-row-h": "3rem",
    "density-card-p": "1rem",
    "density-text": "0.875rem",
    "density-row-py": "0.75rem",
    "density-cell-px": "1rem",
    "density-nav-py": "0.375rem",
  },
  compact: {
    "density-stack": "0.75rem",
    "density-control-h": "2.25rem",
    "density-row-h": "2.5rem",
    "density-card-p": "0.75rem",
    "density-text": "0.8125rem",
    "density-row-py": "0.5rem",
    "density-cell-px": "0.75rem",
    "density-nav-py": "0.25rem",
  },
  dense: {
    "density-stack": "0.5rem",
    "density-control-h": "2rem",
    "density-row-h": "2rem",
    "density-card-p": "0.5rem",
    "density-text": "0.75rem",
    "density-row-py": "0.25rem",
    "density-cell-px": "0.5rem",
    "density-nav-py": "0.125rem",
  },
} as const;

/**
 * The console's and Ops's font stacks (assets/css/roles.css). The values are the brand's
 * (`ACADEMORIX_CONSOLE_FONT_STACKS` in @academorix/brand/theme-definitions), passed in by the build:
 * this package names no typeface. `base` is the `:root` rule, `arabic` the `:root:lang(ar)` one,
 * `scripts` one `:root:lang(<code>)` rule per other script of LANGUAGES-15.md, written after the
 * vetted academy fonts (the apps declare no font family: R1-38b, rule 9).
 */
export interface ConsoleFontStacks {
  base: Readonly<Record<"font-sans" | "font-display" | "font-endorse" | "font-mono", string>>;
  arabic: Readonly<Record<"font-sans" | "font-display" | "font-endorse", string>>;
  scripts: Readonly<Record<string, Readonly<Record<"font-sans" | "font-display", string>>>>;
}
