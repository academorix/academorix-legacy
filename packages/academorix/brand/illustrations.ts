/**
 * The Academorix illustration set (owner decision, 2026-11-11; rule in `docs/standards/ui.md`,
 * "Illustrations"). This file is the only source: the console and the site draw it inline, the
 * mobile app draws it with react-native-svg, and `illustrations.css`, `assets/illustrations/*.svg`
 * and `docs/generated/illustrations.html` are generated from it (README, "Illustrations").
 *
 * Grammar:
 *  1. Solid filled shapes, no outlines. The only strokes are thick cut-outs inside a shape
 *     (`cut`: stroke 10–16, miter joins, butt caps), ending inside it or flush with its edge.
 *  2. Everything leans forward: one group with `skewX(-10)`, the logo's slant. Mirrored in RTL.
 *  3. Brand lime on near-black plus darker limes for depth, only through the illustration tokens.
 *  4. One motif, the same in every drawing: three speed bars trailing the object on its left and
 *     four tall backdrop bars behind it.
 *  5. One object per illustration, inside x 78–206, y 44–206 of the 280 × 240 canvas; no text.
 */

/** What a shape is painted with. `cutout` is the colour a cut shows (close to the panel). */
export type IllustrationTone = "primary" | "shade-1" | "shade-2" | "backdrop" | "cutout";

export type IllustrationTag = "path" | "rect" | "circle" | "ellipse" | "polyline";

export interface IllustrationShape {
  tag: IllustrationTag;
  tone: IllustrationTone;
  /** A cut-out stroke of this width (fill none, miter joins, butt caps); absent = a filled form. */
  cut?: number;
  /** Geometry only (`d`, `x`, `points`, `transform` …): the same names in SVG, React and RN. */
  attrs: Readonly<Record<string, string | number>>;
}

export interface IllustrationArt {
  /** What the picture shows, for the rare case it carries meaning (never rendered as text). */
  label: string;
  shapes: readonly IllustrationShape[];
}

export const ILLUSTRATION_CANVAS = { width: 280, height: 240 } as const;

/** The lean: `skewX(-10)` about the canvas's vertical middle, so the drawing stays centred. */
export const ILLUSTRATION_LEAN = "translate(21.16 0) skewX(-10)";

/** The mirror for right-to-left layouts (wraps the leaning group). */
export const ILLUSTRATION_MIRROR = "translate(280 0) scale(-1 1)";

type Tone = IllustrationTone;
type Shape = IllustrationShape;

const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  tone: Tone = "primary",
  rx = 0,
): Shape => ({
  tag: "rect",
  tone,
  attrs: rx ? { x, y, width, height, rx } : { x, y, width, height },
});
const disc = (cx: number, cy: number, r: number, tone: Tone = "primary"): Shape => ({
  tag: "circle",
  tone,
  attrs: { cx, cy, r },
});
const path = (d: string, tone: Tone = "primary"): Shape => ({ tag: "path", tone, attrs: { d } });
const turned = (shape: Shape, transform: string): Shape => ({
  ...shape,
  attrs: { ...shape.attrs, transform },
});
/** A cut-out stroke along a polyline (`points`) or a path (`d`, starts with M). */
const cut = (width: number, line: string): Shape =>
  line.startsWith("M")
    ? { tag: "path", tone: "cutout", cut: width, attrs: { d: line } }
    : { tag: "polyline", tone: "cutout", cut: width, attrs: { points: line } };

/** The bars every illustration shares: backdrop first, then the three speed bars. */
export const ILLUSTRATION_MOTIF: readonly IllustrationShape[] = [
  rect(32, 20, 16, 40, "backdrop"),
  rect(220, 20, 16, 60, "backdrop"),
  rect(230, 150, 16, 60, "backdrop"),
  rect(40, 182, 16, 40, "backdrop"),
  rect(28, 90, 40, 14, "shade-2"),
  rect(12, 118, 56, 14, "shade-1"),
  rect(36, 146, 32, 14, "shade-2"),
];

const SHIELD = path("M140 46L202 70V122C202 164 173 191 140 204C107 191 78 164 78 122V70Z");
const CALENDAR: readonly Shape[] = [
  rect(82, 62, 116, 138, "primary", 8),
  rect(106, 46, 14, 30, "shade-1", 3),
  rect(160, 46, 14, 30, "shade-1", 3),
  cut(10, "M82 98H198"),
];
const CLIPBOARD: readonly Shape[] = [
  rect(86, 58, 108, 146, "primary", 8),
  rect(114, 44, 52, 32, "shade-1", 4),
];
/** A swatch card: square top, round foot, so the fan turns about the foot without a corner showing. */
const SWATCH = "M96 58H136A6 6 0 0 1 142 64V172A26 26 0 0 1 90 172V64A6 6 0 0 1 96 58Z";
const POLE = rect(88, 46, 12, 158, "shade-1");

export const ILLUSTRATION_ART = {
  // ── Console and site ────────────────────────────────────────────────────────────────────
  "empty-schedule": {
    label: "A calendar page with nothing on it",
    shapes: [...CALENDAR, cut(16, "M116 150H164")],
  },
  attendance: {
    label: "A clipboard with a tick",
    shapes: [...CLIPBOARD, cut(16, "110,136 132,158 170,112")],
  },
  payment: {
    label: "A payment card",
    shapes: [
      rect(78, 78, 128, 94, "primary", 10),
      cut(16, "M78 108H206"),
      rect(96, 136, 30, 20, "cutout", 3),
    ],
  },
  "pennant-win": {
    label: "A flag on its pole with a tick",
    shapes: [POLE, path("M100 54H204L184 92L204 130H100Z"), cut(14, "120,92 136,108 164,76")],
  },
  onboarding: {
    label: "A stopwatch about to start",
    shapes: [
      rect(130, 46, 20, 30, "shade-1", 3),
      turned(rect(180, 70, 16, 24, "shade-1", 3), "rotate(45 188 82)"),
      disc(140, 134, 62),
      cut(14, "140,94 140,134 168,150"),
    ],
  },
  error: {
    label: "A warning triangle",
    shapes: [
      path("M142 50L206 198H78Z"),
      cut(16, "M142 106V154"),
      rect(134, 166, 16, 16, "cutout"),
    ],
  },
  // ── Onboarding steps ────────────────────────────────────────────────────────────────────
  security: {
    label: "A shield with a tick",
    shapes: [SHIELD, cut(16, "110,122 132,146 172,98")],
  },
  plan: {
    label: "A price tag",
    shapes: [
      path("M78 125L116 69H206V181H116Z"),
      disc(118, 125, 10, "cutout"),
      cut(14, "M146 107H188"),
      cut(14, "M146 143H174"),
    ],
  },
  academy: {
    label: "A crest with a star",
    shapes: [
      path("M78 50H112L140 62L168 50H202V130C202 168 172 192 140 204C108 192 78 168 78 130Z"),
      path(
        "M140 88L148.2 110.7L172.3 111.5L153.3 126.3L160 149.5L140 136L120 149.5L126.7 126.3L107.7 111.5L131.8 110.7Z",
        "cutout",
      ),
    ],
  },
  sports: {
    label: "A ball",
    shapes: [
      disc(142, 125, 64),
      cut(12, "M101.04 75.82A76.8 76.8 0 0 1 101.04 174.18"),
      cut(12, "M182.96 75.82A76.8 76.8 0 0 0 182.96 174.18"),
    ],
  },
  branding: {
    label: "A fan of paint swatches",
    shapes: [
      turned(path(SWATCH, "shade-2"), "rotate(36 116 172)"),
      turned(path(SWATCH, "shade-1"), "rotate(18 116 172)"),
      path(SWATCH),
      disc(116, 172, 9, "cutout"),
    ],
  },
  structure: {
    label: "One block over three: an organisation chart",
    shapes: [
      path("M134 96H146V118H188V150H176V130H146V150H134V130H104V150H92V118H134Z", "shade-1"),
      rect(108, 52, 64, 46, "primary", 6),
      rect(78, 150, 38, 48, "primary", 6),
      rect(121, 150, 38, 48, "primary", 6),
      rect(164, 150, 38, 48, "primary", 6),
    ],
  },
  staff: {
    label: "A whistle",
    shapes: [
      rect(118, 78, 16, 22, "shade-1", 3),
      path("M126 96H206V128H168A44 44 0 1 1 126 96Z"),
      disc(126, 140, 16, "cutout"),
      rect(150, 96, 18, 12, "cutout"),
    ],
  },
  fees: {
    label: "A stack of coins",
    shapes: [
      rect(90, 176, 104, 24, "primary", 12),
      rect(100, 144, 104, 24, "shade-1", 12),
      rect(84, 112, 104, 24, "primary", 12),
      rect(98, 80, 104, 24, "shade-1", 12),
      rect(90, 48, 104, 24, "primary", 12),
    ],
  },
  "sample-data": {
    label: "A stack of cards",
    shapes: [
      rect(102, 61, 104, 84, "shade-2", 8),
      rect(90, 83, 104, 84, "shade-1", 8),
      rect(78, 105, 104, 84, "primary", 8),
      cut(14, "M96 133H150"),
      cut(14, "M96 161H132"),
    ],
  },
  language: {
    label: "A globe",
    shapes: [
      disc(142, 125, 64),
      cut(10, "M78 125H206"),
      cut(10, "M142 61V189"),
      { tag: "ellipse", tone: "cutout", cut: 10, attrs: { cx: 142, cy: 125, rx: 31, ry: 52 } },
    ],
  },
  appearance: {
    label: "A disc split into a light half and a dark half",
    shapes: [path("M136 65A60 60 0 0 0 136 185Z"), path("M148 65A60 60 0 0 1 148 185Z", "shade-2")],
  },
  notifications: {
    label: "A bell",
    shapes: [
      disc(142, 52, 9, "shade-1"),
      path("M142 54C176 54 186 84 186 112V148L204 176H80L98 148V112C98 84 108 54 142 54Z"),
      path("M122 186A20 20 0 0 0 162 186Z", "shade-1"),
    ],
  },
  preferences: {
    label: "Two switches, one on and one off",
    shapes: [
      rect(78, 58, 128, 58, "primary", 29),
      disc(177, 87, 18, "cutout"),
      rect(78, 134, 128, 58, "shade-2", 29),
      disc(107, 163, 18, "cutout"),
    ],
  },
  // ── Mobile ──────────────────────────────────────────────────────────────────────────────
  "empty-week": {
    label: "A calendar page with six empty days",
    shapes: [
      ...CALENDAR,
      ...[118, 154].flatMap((y) => [101, 131, 161].map((x) => rect(x, y, 18, 18, "cutout", 2))),
    ],
  },
  "empty-inbox": {
    label: "An empty inbox tray",
    shapes: [
      path("M78 200V140L100 70H184L206 140V200Z"),
      path("M100 136L113 88H171L184 136H164A22 22 0 0 1 120 136Z", "cutout"),
    ],
  },
  "team-pennant": {
    label: "A team pennant on its pole",
    shapes: [POLE, path("M100 54L206 98L100 142Z"), disc(128, 98, 11, "cutout")],
  },
  "welcome-register": {
    label: "A clipboard with a register of three rows",
    shapes: [
      ...CLIPBOARD,
      cut(14, "M108 108H172"),
      cut(14, "M108 138H172"),
      cut(14, "M108 168H148"),
    ],
  },
  "welcome-family": {
    label: "A house",
    shapes: [path("M142 50L204 106H190V200H94V106H80Z"), rect(128, 150, 28, 50, "cutout")],
  },
  "welcome-safety": {
    label: "A shield with a medical cross",
    shapes: [SHIELD, rect(128, 90, 24, 72, "cutout"), rect(104, 114, 72, 24, "cutout")],
  },
  "welcome-progress": {
    label: "Three steps rising",
    shapes: [path("M80 200V152H122V110H164V68H206V200Z")],
  },
  "primer-camera": {
    label: "A camera",
    shapes: [
      rect(116, 64, 52, 30, "shade-1", 6),
      rect(78, 84, 128, 106, "primary", 10),
      disc(142, 138, 32, "cutout"),
      disc(142, 138, 17),
      rect(180, 98, 14, 10, "cutout", 2),
    ],
  },
  "primer-calendar": {
    label: "A calendar page with a plus",
    shapes: [...CALENDAR, cut(16, "M140 124V176"), cut(16, "M114 150H166")],
  },
  "primer-biometric": {
    label: "A padlock",
    shapes: [
      path("M104 116V94A38 38 0 0 1 180 94V116H162V94A20 20 0 0 0 122 94V116Z", "shade-1"),
      rect(88, 112, 108, 90, "primary", 10),
      disc(142, 146, 12, "cutout"),
      rect(136, 150, 12, 30, "cutout"),
    ],
  },
  "primer-profile": {
    label: "A profile card",
    shapes: [
      rect(78, 74, 128, 102, "primary", 10),
      disc(112, 110, 14, "cutout"),
      path("M90 156A22 22 0 0 1 134 156Z", "cutout"),
      cut(12, "M152 106H190"),
      cut(12, "M152 132H178"),
    ],
  },
  "primer-children": {
    label: "A guardian and a child",
    shapes: [
      disc(116, 84, 26),
      path("M80 200V160A36 36 0 0 1 152 160V200Z"),
      disc(184, 136, 17, "shade-1"),
      path("M162 200V182A22 22 0 0 1 206 182V200Z", "shade-1"),
    ],
  },
  "primer-kiosk": {
    label: "A front-desk tablet on its stand with a tick",
    shapes: [
      rect(134, 146, 16, 42, "shade-1"),
      rect(104, 186, 76, 16, "shade-1", 4),
      rect(82, 52, 120, 96, "primary", 8),
      cut(14, "116,100 134,118 168,80"),
    ],
  },
} as const satisfies Record<string, IllustrationArt>;

export type BrandIllustrationName = keyof typeof ILLUSTRATION_ART;

export const ILLUSTRATION_NAMES = Object.keys(ILLUSTRATION_ART) as BrandIllustrationName[];

/** The motif followed by the object: every shape of one illustration, in paint order. */
export function illustrationShapes(name: BrandIllustrationName): readonly IllustrationShape[] {
  return [...ILLUSTRATION_MOTIF, ...ILLUSTRATION_ART[name].shapes];
}

export type IllustrationToken = IllustrationTone | "panel";

/**
 * The illustration tokens per theme. `css` is what `illustrations.css` declares
 * (`--illustration-<token>`, brand variables where one exists); `value` is the same colour
 * resolved, for surfaces without CSS variables (react-native-svg, the static SVG files, email).
 * Light: ink shapes on a pale lime panel. Dark: brand lime on near-black.
 */
export const ILLUSTRATION_TOKENS = {
  light: {
    panel: { css: "var(--volt-100)", value: "#ebffd5" },
    primary: { css: "var(--ink)", value: "#080906" },
    "shade-1": { css: "var(--volt-900)", value: "#1b3f0b" },
    "shade-2": { css: "var(--volt-700)", value: "#3a7411" },
    backdrop: { css: "var(--volt-300)", value: "#d5ffa7" },
    cutout: { css: "var(--volt-100)", value: "#ebffd5" },
  },
  dark: {
    panel: { css: "oklch(0.213 0.032 130)", value: "#141c0c" },
    primary: { css: "var(--volt)", value: "#b5ff56" },
    "shade-1": { css: "oklch(0.746 0.164 128)", value: "#8fbf3f" },
    "shade-2": { css: "oklch(0.618 0.133 128)", value: "#6e9432" },
    backdrop: { css: "oklch(0.309 0.053 135)", value: "#24361a" },
    cutout: { css: "oklch(0.196 0.029 133)", value: "#10180a" },
  },
} as const satisfies Record<
  "light" | "dark",
  Record<IllustrationToken, { css: string; value: string }>
>;

export type IllustrationTheme = keyof typeof ILLUSTRATION_TOKENS;

/** A tone's colour as the CSS variable the page resolves (console, site, any web surface). */
export function illustrationVar(tone: IllustrationToken): string {
  return `var(--illustration-${tone})`;
}

/** The tones of one theme resolved to plain colours (react-native-svg, static files, email). */
export function illustrationColours(theme: IllustrationTheme): Record<IllustrationToken, string> {
  const t = ILLUSTRATION_TOKENS[theme];
  return {
    panel: t.panel.value,
    primary: t.primary.value,
    "shade-1": t["shade-1"].value,
    "shade-2": t["shade-2"].value,
    backdrop: t.backdrop.value,
    cutout: t.cutout.value,
  };
}

function shapeMarkup(shape: IllustrationShape, colour: (tone: IllustrationTone) => string): string {
  const geometry = Object.entries(shape.attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  const paint = shape.cut
    ? `fill="none" stroke="${colour(shape.tone)}" stroke-width="${shape.cut}" stroke-linejoin="miter" stroke-linecap="butt"`
    : `fill="${colour(shape.tone)}"`;
  return `<${shape.tag} ${geometry} ${paint}/>`;
}

/**
 * One illustration as standalone SVG markup. `colours` is a theme's resolved colours
 * (`illustrationColours`); `panel` paints the panel behind it (static files, contact sheet);
 * `mirrored` is the right-to-left drawing; `label` names it, otherwise it is `aria-hidden`.
 */
export function illustrationSvg(
  name: BrandIllustrationName,
  o: {
    colours: Record<IllustrationToken, string>;
    panel?: boolean;
    mirrored?: boolean;
    label?: string;
    width?: number;
  },
): string {
  const { width: w, height: h } = ILLUSTRATION_CANVAS;
  const size = o.width ? ` width="${o.width}" height="${(o.width * h) / w}"` : "";
  const a11y = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  const body = illustrationShapes(name)
    .map((s) => shapeMarkup(s, (tone) => o.colours[tone]))
    .join("");
  const lean = `<g transform="${ILLUSTRATION_LEAN}">${body}</g>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"${size}${a11y}>`,
    o.panel ? `<rect width="${w}" height="${h}" fill="${o.colours.panel}"/>` : "",
    o.mirrored ? `<g transform="${ILLUSTRATION_MIRROR}">${lean}</g>` : lean,
    "</svg>",
  ].join("");
}
