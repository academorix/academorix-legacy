/*
 * The token set a Theme Output carries, grouped by the layer that owns each group (design:
 * Layer Order baseline → tenant → user preset → mode; a later layer overwrites only the
 * groups it owns). Names are HeroUI v3 CSS variables without the leading `--`.
 */

export const TOKEN_GROUPS = {
  surfaces: [
    "background",
    "foreground",
    "surface",
    "surface-foreground",
    "surface-secondary",
    "surface-secondary-foreground",
    "surface-tertiary",
    "surface-tertiary-foreground",
    "overlay",
    "overlay-foreground",
    "muted",
    "border",
    "separator",
    "scrollbar",
    "segment",
    "segment-foreground",
    "segment-edge",
  ],
  default: ["default", "default-foreground", "default-hover"],
  fields: [
    "field-background",
    "field-foreground",
    "field-placeholder",
    "field-border",
    "field-border-hover",
    "field-border-focus",
  ],
  accent: [
    "accent",
    "accent-foreground",
    "accent-hover",
    "accent-soft",
    "accent-soft-foreground",
    "accent-soft-hover",
  ],
  focus: ["focus"],
  link: ["link"],
  /**
   * The academy's own colours, tenant-owned; presets leave them (colour roles, CTO 28 Nov):
   * `academy-accent-*` and `band` / `band-foreground` are the MAIN colour's brand surfaces (the
   * crest's fill, brand chips, the band behind the academy's name), never a button; `mark` and
   * `keyline` are the readable forms of the ACCENT (a mark on a lit fill, the key's ledge and the
   * current page's bar), which also drives `accent`, `focus` and `link`.
   */
  academy: [
    "academy-accent",
    "academy-accent-foreground",
    "academy-accent-soft",
    "academy-accent-soft-foreground",
    "band",
    "band-foreground",
    "mark",
    "keyline",
  ],
  /**
   * The academy's accent, kept for chart series (`--chart-*` derive from it, not from `accent`):
   * the academy's colour or the Academorix baseline, never a person's colour preset (ACA-2372).
   */
  chart: ["chart-accent"],
  /** Locked Semantic Colours: always the baseline's (2.3). */
  semantic: [
    "success",
    "success-foreground",
    "success-soft",
    "success-soft-hover",
    "success-soft-foreground",
    "warning",
    "warning-foreground",
    "warning-soft",
    "warning-soft-hover",
    "warning-soft-foreground",
    /** Amber that may be text, an icon or digits: deep amber in light, the warning colour in dark. */
    "warning-text",
    "danger",
    "danger-foreground",
    "danger-soft",
    "danger-soft-hover",
    "danger-soft-foreground",
  ],
  backdrop: ["backdrop"],
} as const;

export type TokenGroup = keyof typeof TOKEN_GROUPS;
export type TokenName = (typeof TOKEN_GROUPS)[TokenGroup][number];
export type TokenMap = Record<TokenName, string>;

export const TOKEN_NAMES: readonly TokenName[] = Object.values(TOKEN_GROUPS).flat();

/**
 * The groups a person's Colour Preset may recolour: the accent surfaces only (ACA-2372; spec 043
 * 8.3 allowed surfaces, fields and default too, which tinted the whole console). Pages, fields,
 * the academy's second colour, chart series and the status colours stay the academy's.
 */
export const PRESET_GROUPS: readonly TokenGroup[] = ["accent", "focus", "link"];

export const SEMANTIC_TOKENS: readonly TokenName[] = TOKEN_GROUPS.semantic;

/** Radius steps; `md` is the baseline (semantic.ts BASE_RADIUS): fields = radius × 1.5. */
export const RADIUS_STEPS = {
  none: { radius: "0rem", fieldRadius: "0rem" },
  sm: { radius: "0.25rem", fieldRadius: "0.375rem" },
  md: { radius: "0.5rem", fieldRadius: "0.75rem" },
  lg: { radius: "0.75rem", fieldRadius: "1rem" },
  full: { radius: "1rem", fieldRadius: "9999px" },
} as const;

export type RadiusStep = keyof typeof RADIUS_STEPS;
export const RADIUS_STEP_IDS = Object.keys(RADIUS_STEPS) as RadiusStep[];

/** Text size steps → root scale (8.5). */
export const TEXT_SCALE = { sm: 0.9375, md: 1, lg: 1.125, xl: 1.25 } as const;
export type TextSize = keyof typeof TEXT_SCALE;
export const TEXT_SIZES = Object.keys(TEXT_SCALE) as TextSize[];

export type ColorMode = "light" | "dark";
export type ModePreference = ColorMode | "system";
export const MODE_PREFERENCES: readonly ModePreference[] = ["light", "dark", "system"];

export const isTokenName = (s: string): s is TokenName =>
  (TOKEN_NAMES as readonly string[]).includes(s);
