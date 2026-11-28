/**
 * Player-card tier frames. Every value is a role from the fixed brand palette (Amber, Graphite,
 * Chalk, Night and the surface/muted roles) — no new colours, and never volt: volt stays the
 * single action colour in any view. The tier changes the frame's edge, ground and notch count;
 * the sport changes only the surface pattern and pictogram.
 *
 * Keys follow the domain's `Tier` ("diamond" is displayed as "Elite" — `TIER_LABEL` in
 * `@academorix/domain`). `token` names the CSS custom property in `tokens.css` (web/console);
 * `light`/`dark` are the same tokens resolved to sRGB hex for native, where the Uniwind theme
 * doesn't expose the amber scale.
 */
import { sportPatternDataUri, type SportPatternKey } from "./sport-patterns";

export type TierFrameKey = "bronze" | "silver" | "gold" | "diamond";

export interface TierFrameColors {
  /** Card ground. */
  ground: string;
  /** Frame edge and notches. */
  edge: string;
  /** Text and figures on the ground. */
  ink: string;
  /** Pattern stroke on the ground (low-contrast). */
  pattern: string;
}

export interface TierFrame {
  /** Number of 12°-lean notches cut in the frame's top edge (1 bronze … 4 elite). */
  notches: 1 | 2 | 3 | 4;
  /** Frame edge width in px at card width 320. */
  edgeWidth: number;
  /** CSS custom properties from `tokens.css`. */
  token: TierFrameColors;
  light: TierFrameColors;
  dark: TierFrameColors;
  /** A CSS background for web holo surfaces (HeroUI Pro `HoloCard gradient`). */
  gradient: string;
}

export const TIER_FRAMES: Readonly<Record<TierFrameKey, TierFrame>> = {
  bronze: {
    notches: 1,
    edgeWidth: 2,
    token: {
      ground: "var(--surface-secondary)",
      edge: "var(--amber-900)",
      ink: "var(--foreground)",
      pattern: "var(--border)",
    },
    light: { ground: "#eff1eb", edge: "#79520a", ink: "#151711", pattern: "#d3d5cf" },
    dark: { ground: "#1c1d1a", edge: "#d8961b", ink: "#f5f5f4", pattern: "#373835" },
    gradient: "linear-gradient(150deg, var(--surface-secondary), var(--surface-tertiary))",
  },
  silver: {
    notches: 2,
    edgeWidth: 2,
    token: {
      ground: "var(--surface-tertiary)",
      edge: "var(--muted)",
      ink: "var(--foreground)",
      pattern: "var(--border)",
    },
    light: { ground: "#e5e7e1", edge: "#575952", ink: "#151711", pattern: "#d3d5cf" },
    dark: { ground: "#262724", edge: "#abada9", ink: "#f5f5f4", pattern: "#373835" },
    gradient: "linear-gradient(150deg, var(--surface-tertiary), var(--surface-secondary))",
  },
  gold: {
    notches: 3,
    edgeWidth: 3,
    token: {
      ground: "var(--amber-100)",
      edge: "var(--amber-700)",
      ink: "var(--graphite)",
      pattern: "var(--amber-300)",
    },
    light: { ground: "#fdefcf", edge: "#d8961b", ink: "#151711", pattern: "#ffd97d" },
    dark: { ground: "#fdefcf", edge: "#f8bd40", ink: "#151711", pattern: "#ffd97d" },
    gradient: "linear-gradient(150deg, var(--amber-100), var(--amber-300))",
  },
  diamond: {
    notches: 4,
    edgeWidth: 3,
    token: {
      ground: "var(--night)",
      edge: "var(--amber-300)",
      ink: "var(--chalk)",
      pattern: "var(--graphite)",
    },
    light: { ground: "#090b08", edge: "#ffd97d", ink: "#f5f5f4", pattern: "#262724" },
    dark: { ground: "#090b08", edge: "#ffd97d", ink: "#f5f5f4", pattern: "#262724" },
    gradient: "linear-gradient(150deg, var(--night), var(--graphite))",
  },
};

/** The frame for untiered cards (lane card, PB board, level card): the plain surface. */
export const NEUTRAL_FRAME: TierFrame = {
  notches: 1,
  edgeWidth: 1,
  token: {
    ground: "var(--surface)",
    edge: "var(--border)",
    ink: "var(--foreground)",
    pattern: "var(--border)",
  },
  light: { ground: "#ffffff", edge: "#d3d5cf", ink: "#151711", pattern: "#e5e7e1" },
  dark: { ground: "#131411", edge: "#373835", ink: "#f5f5f4", pattern: "#262724" },
  gradient: "linear-gradient(150deg, var(--surface), var(--surface-secondary))",
};

export function tierFrame(tier: TierFrameKey | null | undefined): TierFrame {
  return tier ? TIER_FRAMES[tier] : NEUTRAL_FRAME;
}

/** The custom properties a holo card reads (HeroUI Pro `HoloCard`'s own variables). */
export interface HoloCardVars {
  "--holo-card-width": string;
  "--holo-card-height": string;
  "--holo-card-radius": string;
  "--holo-card-bleed": string;
  "--holo-card-inset-color": string;
  "--holo-card-texture-opacity": string;
  "--holo-card-pattern-opacity": string;
}

/** Everything a HeroUI Pro `HoloCard` needs to be an Academorix player card. */
export interface HoloCardDress {
  frame: TierFrame;
  /** `HoloCard gradient`: the tier's ground. */
  gradient: string;
  /** `HoloCard patternSrc`: the sport's surface pattern in the tier's pattern colour. */
  patternSrc: string;
  /** `HoloCard patternSize`. */
  patternSize: string;
  /** The root's style: the card's box and the overlays' strength. */
  vars: HoloCardVars;
  /** `HoloCard.Surface`'s style: the tier's edge drawn inside the card. */
  edge: { outline: string; outlineOffset: number };
}

/** The player card's box in px (the console's card face; the website scales it). */
export interface HoloCardBox {
  width: number;
  height: number;
  radius: number;
  bleed: number;
}

/**
 * The one dressing of the holo player card (owner, 28 Nov, round 2: "the real holo card"): HeroUI
 * Pro `HoloCard` in the tier's frame (ground, edge, notches) with the sport's surface pattern as its
 * texture, no rainbow foil, the palette never changed by the sport. The console's card preview and
 * the website's cards both take it, so the two draw the same card. `theme` picks the literal colour
 * of the texture (a data URI cannot read a CSS variable). No tier carries a sheen, glare or foil
 * band (owner, 28 Nov, round 5).
 */
export function holoCardDress(
  tier: TierFrameKey | null | undefined,
  pattern: SportPatternKey,
  theme: "light" | "dark",
  box: HoloCardBox,
): HoloCardDress {
  const frame = tierFrame(tier);
  return {
    frame,
    gradient: frame.gradient,
    patternSrc: sportPatternDataUri(pattern, frame[theme].pattern),
    patternSize: "240px 120px",
    vars: {
      "--holo-card-width": `${box.width}px`,
      "--holo-card-height": `${box.height}px`,
      "--holo-card-radius": `${box.radius}px`,
      "--holo-card-bleed": `${box.bleed}px`,
      "--holo-card-inset-color": frame.token.edge,
      "--holo-card-texture-opacity": "0.35",
      "--holo-card-pattern-opacity": "0.5",
    },
    edge: {
      outline: `${frame.edgeWidth}px solid ${frame.token.edge}`,
      outlineOffset: -frame.edgeWidth,
    },
  };
}

/**
 * Belt swatches. Belt colours are sport content (a green belt is green), not brand colours:
 * they appear only as the belt band itself, never on a control. Keyed by the colour word that
 * starts a belt name ("Green", "Brown tip" → "brown").
 */
export const BELT_SWATCHES: Readonly<Record<string, string>> = {
  white: "#f5f5f4",
  yellow: "#f9d544",
  orange: "#f68c36",
  red: "#c51d28",
  green: "#2a904b",
  blue: "#0f74c5",
  purple: "#7945ab",
  brown: "#774826",
  black: "#151712",
};

/** The swatch for a belt name, or null when its colour word is unknown. */
export function beltSwatch(belt: string | null | undefined): string | null {
  const word = belt?.toLowerCase().split(/[\s-]+/)[0] ?? "";
  return BELT_SWATCHES[word] ?? null;
}
