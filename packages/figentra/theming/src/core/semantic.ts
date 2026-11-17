/*
 * THE single source of truth for the semantic theme tokens (light + dark) of every Academorix
 * surface — console and landing (HeroUI v3 CSS variables) and mobile (Uniwind + HeroUI Native).
 *
 *   semantic.ts ──► computeTheme() baseline (tenant themes and presets layer on top)
 *              ├──► css/theme.css   (web: :root/.light + .dark blocks)   ← scripts/build.ts
 *              └──► css/native.css  (Uniwind: @variant light / dark)      ← scripts/build.ts
 *
 * The drift test (test/semantic.drift.test.ts) fails when either CSS file is stale. Colours are
 * oklch, derived from the brand primitives below (themselves the brand kit's hex values:
 * volt #B5FF56, graphite #151711, paper #F9FBF5, night #090B08); the same test pins the
 * primitives to @academorix/brand/tokens.css.
 *
 * Fields carry a real edge colour in both modes (`field-border`, `-hover`, `-focus`, 3:1 against
 * the page and the fill). Where `field-border-width` is 0 px (css/theme.css and css/native.css:
 * the landing, the academy sites, the app) the edge draws nothing and the fill is visibly distinct
 * from both the page (`background`) and a card (`surface`), ΔL ≥ 0.06. css/roles.css (console and
 * Ops only) sets the width to 1 px and the fill to `var(--surface)` (FIELD_LOOK), so there the
 * edge does the work and an academy's field follows its own surface. Radius roles live below (RADIUS_ROLES): see
 * docs/plans/radius-and-field-unification.md.
 */

import type { ColorMode, TokenName } from "./tokens";

/** Brand primitives (oklch of the brand kit's hex values). */
export const BRAND_PRIMITIVES = {
  volt: "oklch(0.92 0.209 130)",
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
 * Base radius: controls 8 px, fields 12 px (HeroUI's field = radius × 1.5). Feeds css/theme.css and
 * css/native.css only (the landing and the app keep these in release 1); the console and Ops get
 * RADIUS_ROLES from css/roles.css instead.
 */
export const BASE_RADIUS = { radius: "0.5rem", fieldRadius: "0.75rem" } as const;

/**
 * The four corner roles of the console and Ops (css/roles.css). A mark is 2 px, a control 4 px,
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
 * The one field look of css/roles.css, both modes: a 1 px edge, and the fill is the card's own
 * colour (`--surface`: white in light, the dark surface in dark; an academy's tinted surface in
 * its own look). The run time never writes `field-background` (src/web/vars.ts), so this wins;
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
    segment: P.white,
    "segment-foreground": P.graphite,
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
    "success-soft-foreground": "oklch(0.41 0.085 180)",
    warning: "oklch(0.645 0.148 62)",
    "warning-foreground": P.graphite,
    "warning-soft": "oklch(0.95 0.042 65)",
    "warning-soft-foreground": "oklch(0.43 0.119 65)",
    // Amber as text, an icon or a count's digits on Paper: warning itself is 3.4:1 there, so light
    // takes the deep amber (the soft foreground). R1-22; docs/standards/theming.md section 4.
    "warning-text": "oklch(0.43 0.119 65)",
    danger: "oklch(0.53 0.2 25)",
    "danger-foreground": P.white,
    "danger-soft": "oklch(0.95 0.045 25)",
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
    segment: "oklch(0.295 0.008 125)",
    "segment-foreground": P.chalk,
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
    "accent-foreground": P.ink,
    "accent-soft": "oklch(0.3 0.07 130)",
    "accent-soft-foreground": P.chalk,
    focus: P.volt,
    link: P.volt,
    mark: P.volt,
    keyline: P.volt,
    success: "oklch(0.74 0.13 178)",
    "success-foreground": P.ink,
    "success-soft": "oklch(0.3 0.05 178)",
    "success-soft-foreground": P.chalk,
    warning: "oklch(0.82 0.13 70)",
    "warning-foreground": P.ink,
    "warning-soft": "oklch(0.3 0.05 70)",
    "warning-soft-foreground": P.chalk,
    // On a dark ground the warning colour itself reads (6:1 or better).
    "warning-text": "oklch(0.82 0.13 70)",
    danger: "oklch(0.7 0.19 25)",
    "danger-foreground": P.ink,
    "danger-soft": "oklch(0.3 0.05 25)",
    "danger-soft-foreground": P.chalk,
    backdrop: "oklch(0.08 0.004 125 / 0.6)",
  },
};

/**
 * Surface and overlay shadows that are drawn as a 1 px ring, in dark (css/theme.css only). They
 * follow the lifted ladder through `--separator` and `--border`, so an academy's tint follows too.
 * Light keeps the brand file's shadows (unchanged).
 */
export const DARK_SHADOWS = {
  "surface-shadow": "0 0 0 1px var(--separator)",
  "overlay-shadow": "0 0 0 1px var(--border), 0 16px 32px -8px oklch(0 0 0 / 0.55)",
} as const;

/** Non-colour variables every web/native theme block also carries (0 px edge: css/theme.css, css/native.css). */
export const FIELD_CHROME = {
  "field-border-width": "0px",
  "field-shadow": "0 0 0 0 transparent inset",
} as const;
