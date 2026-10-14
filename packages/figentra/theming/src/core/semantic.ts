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
 * Fields are borderless and filled (HeroUI's own default): `field-border` is transparent and
 * `field-background` is a fill visibly distinct from both the page (`background`) and a card
 * (`surface`) — ΔL ≥ 0.06 — with the focus ring in the accent family (≥ 3:1 on the fill).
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

/** Base radius: controls 8 px, fields 12 px (HeroUI's field = radius × 1.5). */
export const BASE_RADIUS = { radius: "0.5rem", fieldRadius: "0.75rem" } as const;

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
    // Filled, borderless field: 0.065 below paper, 0.08 below a white card.
    "field-background": "oklch(0.92 0.01 120)",
    "field-foreground": P.graphite,
    "field-placeholder": "oklch(0.47 0.01 120)",
    "field-border": TRANSPARENT,
    "field-border-hover": TRANSPARENT,
    "field-border-focus": TRANSPARENT,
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
    danger: "oklch(0.53 0.2 25)",
    "danger-foreground": P.white,
    "danger-soft": "oklch(0.95 0.045 25)",
    "danger-soft-foreground": "oklch(0.43 0.13 25)",
    backdrop: "oklch(0.135 0.006 125 / 0.4)",
  },
  dark: {
    background: P.night,
    foreground: P.chalk,
    surface: "oklch(0.19 0.006 125)",
    "surface-foreground": P.chalk,
    "surface-secondary": "oklch(0.23 0.006 125)",
    "surface-secondary-foreground": P.chalk,
    "surface-tertiary": "oklch(0.27 0.006 125)",
    "surface-tertiary-foreground": P.chalk,
    overlay: "oklch(0.21 0.006 125)",
    "overlay-foreground": P.chalk,
    muted: "oklch(0.745 0.005 125)",
    border: "oklch(0.34 0.006 125)",
    separator: "oklch(0.26 0.006 125)",
    segment: "oklch(0.27 0.006 125)",
    "segment-foreground": P.chalk,
    default: "oklch(0.3 0.006 125)",
    "default-foreground": P.chalk,
    // Filled, borderless field: 0.13 above night, 0.085 above a card, 0.065 above a dialog.
    "field-background": "oklch(0.275 0.006 125)",
    "field-foreground": P.chalk,
    "field-placeholder": "oklch(0.7 0.005 125)",
    "field-border": TRANSPARENT,
    "field-border-hover": TRANSPARENT,
    "field-border-focus": TRANSPARENT,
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
    danger: "oklch(0.7 0.19 25)",
    "danger-foreground": P.ink,
    "danger-soft": "oklch(0.3 0.05 25)",
    "danger-soft-foreground": P.chalk,
    backdrop: "oklch(0.08 0.004 125 / 0.6)",
  },
};

/** Non-colour variables every web/native theme block also carries (borderless fields). */
export const FIELD_CHROME = {
  "field-border-width": "0px",
  "field-shadow": "0 0 0 0 transparent inset",
} as const;
