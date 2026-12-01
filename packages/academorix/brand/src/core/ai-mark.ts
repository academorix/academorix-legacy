/**
 * The Academorix AI look (owner design, 2026-11-12, preview canvas artboard "AI mark"; rule in
 * `apps/academorix/help/src/internal/standards/ui.md`, "Academorix AI"). This file is the only source: the console and the site
 * draw the mark inline, the mobile app draws it with react-native-svg, and `ai.css` and
 * `assets/ai/*.svg` are generated from it by `apps/academorix/mobile/src/functions/__tests__/ai-mark-set.test.ts` (README,
 * "Academorix AI").
 *
 * The mark: three slanted speed bars trailing a ball, the brand motif (the illustrations' speed
 * bars) as a 24 × 24 icon. It replaces stock sparkles everywhere AI appears.
 *  1. The bars lean with the brand (`--lean: -12deg`); the ball does not lean (a ball is round).
 *  2. Volt on Night; the readable grass-volt on Paper (Volt is never a line on a light ground).
 *     It stays Academorix lime inside an academy, like the logo.
 *  3. Mirrored in right-to-left layouts: the bars trail the ball on the reading side.
 *  4. Still at rest. While AI works the bars streak one after another; the ball stays.
 *     No motion under reduced motion.
 */

export const AI_MARK_SIZE = 24;
export const AI_MARK_VIEWBOX = `0 0 ${AI_MARK_SIZE} ${AI_MARK_SIZE}`;

/** The bars' group transform: the brand lean, then 3 units right so they stay inside the box. */
export const AI_MARK_LEAN = "skewX(-12) translate(3 0)";

/** The mirror for right-to-left layouts (wraps the whole mark). */
export const AI_MARK_MIRROR = `translate(${AI_MARK_SIZE} 0) scale(-1 1)`;

/** Smallest size: 16 px on its own; 12 px only inline beside caption text (the "AI draft" line). */
export const AI_MARK_MIN_SIZE = { alone: 16, inline: 12 } as const;

export interface AiMarkShape {
  tag: "rect" | "circle";
  /** Geometry only: the same names in SVG, React and react-native-svg. */
  attrs: Readonly<Record<string, number>>;
}

const bar = (x: number, y: number, width: number): AiMarkShape => ({
  tag: "rect",
  attrs: { x, y, width, height: 2.4, rx: 1.2 },
});

/** The three speed bars, top to bottom: unequal lengths, the middle one longest (on the ball's line). */
export const AI_MARK_BARS: readonly AiMarkShape[] = [
  bar(3, 6.4, 9),
  bar(0.5, 10.8, 12),
  bar(5, 15.2, 7),
];

/** The ball the bars trail. Never leans, never moves. */
export const AI_MARK_BALL: AiMarkShape = { tag: "circle", attrs: { cx: 18.5, cy: 12, r: 4.2 } };

/** The colour roles of the AI look. */
export type AiToken = "ink" | "glint" | "edge" | "edge-still" | "on-volt";

/**
 * The AI tokens per theme. `css` is what `ai.css` declares (`--ai-<token>`, brand primitives,
 * never a tenant role, so the look stays Academorix lime inside an academy); `value` is the same
 * colour resolved, for surfaces without CSS variables (react-native-svg, static files, email).
 *
 * - `ink`: the mark, the "AI" label, the hint link and the AI draft label. Text-safe (AA) on the
 *   page, the card and the nested surface.
 * - `glint`: the highlight that sweeps along the AiAction edge.
 * - `edge`: the AiAction edge at rest (after its sweep, and after use). 3:1 on the page and the
 *   card, so the control's boundary is visible without the sweep. It sits on the page or a card,
 *   never on a nested surface.
 * - `edge-still`: the edge under reduced motion: the full ink, since there is no sweep to show it.
 * - `on-volt`: the mark on a Volt ground (marketing, the volt asset). Never an app control.
 */
export const AI_TOKENS = {
  light: {
    ink: { css: "var(--grass-volt)", value: "#3a7411" },
    glint: { css: "oklch(0.62 0.17 133)", value: "#5b9a10" },
    edge: {
      css: "color-mix(in oklab, var(--grass-volt) 60%, oklch(0.87 0.008 120))",
      value: "#779b65",
    },
    "edge-still": { css: "var(--grass-volt)", value: "#3a7411" },
    "on-volt": { css: "var(--graphite)", value: "#151711" },
  },
  dark: {
    ink: { css: "var(--volt)", value: "#b5ff56" },
    glint: { css: "var(--volt-100)", value: "#ebffd5" },
    edge: {
      css: "color-mix(in oklab, var(--volt) 60%, oklch(0.34 0.006 125))",
      value: "#80aa51",
    },
    "edge-still": { css: "var(--volt)", value: "#b5ff56" },
    "on-volt": { css: "var(--graphite)", value: "#151711" },
  },
} as const satisfies Record<"light" | "dark", Record<AiToken, { css: string; value: string }>>;

export type AiTheme = keyof typeof AI_TOKENS;

/** The order `ai.css` declares the colour tokens in. */
export const AI_TOKEN_ORDER: readonly AiToken[] = ["ink", "glint", "edge", "edge-still", "on-volt"];

/** A token as the CSS variable the page resolves (console, site, any web surface). */
export function aiVar(token: AiToken): string {
  return `var(--ai-${token})`;
}

/** The tokens of one theme resolved to plain colours (react-native-svg, static files, email). */
export function aiColours(theme: AiTheme): Record<AiToken, string> {
  const t = AI_TOKENS[theme];
  return {
    ink: t.ink.value,
    glint: t.glint.value,
    edge: t.edge.value,
    "edge-still": t["edge-still"].value,
    "on-volt": t["on-volt"].value,
  };
}

/** `--ease-burst` as numbers, for Reanimated's `Easing.bezier`. */
export const AI_EASE_BURST = [0.16, 1, 0.3, 1] as const;

/**
 * The motion of the AI look. The CSS variables in `ai.css` carry the same numbers; mobile reads
 * these. Both stop under reduced motion.
 *
 * - `streak` (the thinking state): each bar grows from `fromScaleX` to full length about its end
 *   nearest the ball, peaks at `peakAt` of the cycle and falls back; bar 2 starts `staggerMs` after
 *   bar 1, bar 3 after bar 2. Repeats while AI works. The ball stays.
 * - `sweep` (the AiAction edge): one slanted highlight passes along the edge once, on first
 *   appearance and on hover or focus, then the edge is still. Never repeats on its own.
 */
export const AI_MOTION = {
  streak: {
    durationMs: 900,
    staggerMs: 80,
    fromScaleX: 0.3,
    fromOpacity: 0.5,
    peakAt: 0.4,
    ease: AI_EASE_BURST,
  },
  sweep: {
    durationMs: 1400,
    /** The highlight's slant: square to the edge plus the brand lean (90° + 12°). */
    angleDeg: 102,
    ease: AI_EASE_BURST,
  },
  /** The AiAction edge width in px. */
  edgeWidth: 1.5,
} as const;

function shapeMarkup(shape: AiMarkShape, fill: string): string {
  const geometry = Object.entries(shape.attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  return `<${shape.tag} ${geometry} fill="${fill}"/>`;
}

/**
 * The mark as standalone SVG markup. `colour` is a resolved colour (`aiColours(theme).ink`) or
 * `currentColor` (the default) for inline web use; `mirrored` is the right-to-left mark; `label`
 * names it (the mark alone carries meaning), otherwise it is `aria-hidden` (beside the word "AI").
 * The bars' group carries `class="ai-mark-bars"` so `ai.css` can streak them (`.ai-thinking`).
 */
export function aiMarkSvg(
  o: { colour?: string; mirrored?: boolean; label?: string; size?: number } = {},
): string {
  const fill = o.colour ?? "currentColor";
  const size = o.size ? ` width="${o.size}" height="${o.size}"` : "";
  const a11y = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  const bars = AI_MARK_BARS.map((s) => shapeMarkup(s, fill)).join("");
  const body = `<g class="ai-mark-bars" transform="${AI_MARK_LEAN}">${bars}</g>${shapeMarkup(AI_MARK_BALL, fill)}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${AI_MARK_VIEWBOX}"${size}${a11y}>`,
    o.mirrored ? `<g transform="${AI_MARK_MIRROR}">${body}</g>` : body,
    "</svg>",
  ].join("");
}
