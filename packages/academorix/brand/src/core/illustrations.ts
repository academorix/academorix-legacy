/**
 * The Academorix illustration set (owner decision, 2026-11-11; rule in `apps/academorix/docs/src/internal/standards/ui.md`,
 * "Illustrations"). This file is the only source: the console and the site draw it inline, the
 * mobile app draws it with react-native-svg, and `illustrations.css`, `assets/illustrations/*.svg`
 * and `assets/docs/generated/illustrations.html` are generated from it (README, "Illustrations").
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
  /**
   * A named half of the object a screen may paint in another tone (`perf-boots`: `left`,
   * `right`); see `illustrationShapes`. Absent on every other shape.
   */
  part?: string;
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
const oval = (cx: number, cy: number, rx: number, ry: number, tone: Tone = "primary"): Shape => ({
  tag: "ellipse",
  tone,
  attrs: { cx, cy, rx, ry },
});
const turned = (shape: Shape, transform: string): Shape => ({
  ...shape,
  attrs: { ...shape.attrs, transform },
});
/** A cut-out stroke along a polyline (`points`) or a path (`d`, starts with M). */
const cut = (width: number, line: string): Shape =>
  line.startsWith("M")
    ? { tag: "path", tone: "cutout", cut: width, attrs: { d: line } }
    : { tag: "polyline", tone: "cutout", cut: width, attrs: { points: line } };

/** A cut-out ring: a circle drawn as a cut of this width. */
const ring = (width: number, cx: number, cy: number, r: number): Shape => ({
  tag: "circle",
  tone: "cutout",
  cut: width,
  attrs: { cx, cy, r },
});
/** Names the half of the object these shapes belong to (`IllustrationShape.part`). */
const partOf = (part: string, shapes: readonly Shape[]): Shape[] =>
  shapes.map((s) => ({ ...s, part }));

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
/** The ball of `sports` at another size: a disc with its two seams. */
const ball = (cx: number, cy: number, r: number): Shape[] => {
  const dx = +(r * 0.64).toFixed(2);
  const dy = +(r * 0.768).toFixed(2);
  const seam = +(r * 1.2).toFixed(2);
  return [
    disc(cx, cy, r),
    cut(10, `M${cx - dx} ${cy - dy}A${seam} ${seam} 0 0 1 ${cx - dx} ${cy + dy}`),
    cut(10, `M${cx + dx} ${cy - dy}A${seam} ${seam} 0 0 0 ${cx + dx} ${cy + dy}`),
  ];
};
/** A racket or bat is drawn upright, then turned so its head leads. */
const SWING = "rotate(28 142 125)";
/** One lane of a track bend: a band between two radii about (124, 125), open to the left. */
const lane = (outer: number, inner: number, tone: Tone): Shape =>
  path(
    `M78 ${125 - outer}H124A${outer} ${outer} 0 0 1 124 ${125 + outer}H78V${125 + inner}H124A${inner} ${inner} 0 0 0 124 ${125 - inner}H78Z`,
    tone,
  );
/** The left boot seen from above, toe up; the right boot is its mirror about x = 142. */
// rtl-physical: a drawn left / right boot pair, not a layout direction.
const boot = (side: "left" | "right"): Shape[] => {
  const x = (v: number) => (side === "left" ? v : 284 - v);
  const lace = (y: number) => cut(10, `M${x(109) - 13} ${y}H${x(109) + 13}`);
  return partOf(side, [
    path(
      `M${x(108)} 48C${x(126)} 48 ${x(136)} 64 ${x(136)} 88C${x(136)} 108 ${x(130)} 120 ${x(130)} 138C${x(130)} 152 ${x(134)} 162 ${x(134)} 178C${x(134)} 194 ${x(124)} 202 ${x(110)} 202C${x(96)} 202 ${x(86)} 194 ${x(86)} 178C${x(86)} 162 ${x(90)} 152 ${x(88)} 138C${x(86)} 120 ${x(80)} 108 ${x(80)} 86C${x(80)} 62 ${x(92)} 48 ${x(108)} 48Z`,
    ),
    oval(x(110), 166, 15, 24, "cutout"),
    lace(84),
    lace(104),
    lace(124),
  ]);
};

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
  // ── Sports (one per sport key, read through `sport(key).illustration` in @academorix/domain) ──
  "sport-football": {
    label: "A football",
    shapes: [
      disc(142, 125, 64),
      path("M142 101L164.8 117.6L156.1 144.4H127.9L119.2 117.6Z", "cutout"),
      cut(10, "M142 105V61"),
      cut(10, "M161 118.8L202.9 105.2"),
      cut(10, "M153.8 141.2L179.6 176.8"),
      cut(10, "M130.2 141.2L104.4 176.8"),
      cut(10, "M123 118.8L81.1 105.2"),
    ],
  },
  "sport-futsal": {
    label: "A futsal ball in front of a small goal",
    shapes: [
      rect(94, 78, 96, 96, "shade-2"),
      cut(10, "M126 78V174"),
      cut(10, "M158 78V174"),
      cut(10, "M94 110H190"),
      cut(10, "M94 142H190"),
      path("M78 62H206V174H190V78H94V174H78Z", "shade-1"),
      disc(160, 162, 40),
      path("M160 145L176.2 156.7L170 175.8H150L143.8 156.7Z", "cutout"),
    ],
  },
  "sport-basketball": {
    label: "A basketball dropping through a hoop",
    shapes: [
      path("M100 140H184L170 204H114Z", "shade-2"),
      cut(10, "M128 140V204"),
      cut(10, "M156 140V204"),
      disc(142, 96, 50),
      cut(10, "M142 46V146"),
      cut(10, "M92 96H192"),
      cut(10, "M106.6 60.6A56 56 0 0 1 106.6 131.4"),
      cut(10, "M177.4 60.6A56 56 0 0 0 177.4 131.4"),
      rect(84, 128, 116, 18, "shade-1", 9),
    ],
  },
  "sport-tennis": {
    label: "A tennis racket and a ball",
    shapes: [
      turned(path("M122 136H162L151 168H133Z", "shade-1"), SWING),
      turned(rect(132, 164, 20, 42, "primary", 4), SWING),
      turned(oval(142, 96, 42, 50), SWING),
      turned(cut(10, "M128 49V143"), SWING),
      turned(cut(10, "M156 49V143"), SWING),
      turned(cut(10, "M102.5 80H181.5"), SWING),
      turned(cut(10, "M102.5 112H181.5"), SWING),
      disc(184, 176, 20, "shade-1"),
    ],
  },
  "sport-padel": {
    label: "A padel bat and a ball",
    shapes: [
      turned(rect(131, 160, 22, 46, "shade-1", 4), SWING),
      turned(path("M142 48A52 52 0 0 1 180 135L158 166H126L104 135A52 52 0 0 1 142 48Z"), SWING),
      ...[
        [142, 100],
        [120, 82],
        [164, 82],
        [120, 118],
        [164, 118],
      ].map(([x, y]) => turned(disc(x!, y!, 8, "cutout"), SWING)),
      disc(184, 176, 20, "shade-1"),
    ],
  },
  "sport-volleyball": {
    label: "A volleyball",
    shapes: [
      disc(142, 125, 64),
      cut(12, "M142 125A60 60 0 0 1 153.1 62"),
      cut(12, "M142 125A60 60 0 0 1 191 166.1"),
      cut(12, "M142 125A60 60 0 0 1 81.9 146.9"),
    ],
  },
  "sport-handball": {
    label: "A handball",
    shapes: [
      disc(142, 125, 64),
      cut(10, "M168 125L155 147.5H129L116 125L129 102.5H155Z"),
      cut(10, "M168 125H206"),
      cut(10, "M155 147.5L174 180.4"),
      cut(10, "M129 147.5L110 180.4"),
      cut(10, "M116 125H78"),
      cut(10, "M129 102.5L110 69.6"),
      cut(10, "M155 102.5L174 69.6"),
    ],
  },
  "sport-swimming": {
    label: "A pair of swimming goggles",
    shapes: [
      path("M78 136C78 44 206 44 206 136H188C188 68 96 68 96 136Z", "shade-1"),
      rect(78, 112, 58, 64, "primary", 24),
      rect(148, 112, 58, 64, "primary", 24),
      rect(130, 134, 24, 16),
      rect(91, 125, 32, 38, "cutout", 14),
      rect(161, 125, 32, 38, "cutout", 14),
    ],
  },
  "sport-athletics": {
    label: "A running spike",
    shapes: [
      path("M114 178H130L122 200ZM142 178H158L150 200ZM170 178H186L178 200Z", "shade-1"),
      rect(78, 164, 128, 14, "shade-1", 4),
      path(
        "M84 164V118C84 108 90 102 98 104C104 106 108 112 114 112C120 112 122 100 132 100L172 136C190 138 204 144 204 158V164Z",
      ),
      cut(10, "M142 109L128.6 123.9"),
      cut(10, "M155 120.7L141.6 135.6"),
    ],
  },
  "sport-karate": {
    label: "A tied belt",
    shapes: [
      rect(78, 80, 128, 28, "primary", 4),
      path("M128 106L100 190H126L148 114Z"),
      path("M156 106L184 190H158L136 114Z"),
      cut(10, "M108 166H133"),
      cut(10, "M151 166H176"),
      rect(122, 74, 40, 40, "shade-2", 6),
    ],
  },
  "sport-gymnastics": {
    label: "A pair of gymnastics rings",
    shapes: [
      rect(86, 44, 112, 12, "shade-1"),
      rect(103, 44, 14, 90, "shade-1"),
      rect(167, 44, 14, 90, "shade-1"),
      disc(110, 160, 30),
      disc(110, 160, 15, "cutout"),
      disc(174, 160, 30),
      disc(174, 160, 15, "cutout"),
    ],
  },
  // ── Surfaces (where a sport is played; `sport(key).illustration.surface`) ───────────────
  "surface-pitch": {
    label: "A pitch seen from above",
    shapes: [
      rect(78, 44, 128, 162, "shade-2", 8),
      rect(92, 58, 100, 134),
      cut(10, "M92 125H192"),
      ring(10, 142, 125, 22),
      cut(10, "120,58 120,80 164,80 164,58"),
      cut(10, "120,192 120,170 164,170 164,192"),
    ],
  },
  "surface-court": {
    label: "A court seen from above",
    shapes: [
      rect(78, 44, 128, 162, "shade-2", 8),
      rect(94, 60, 96, 130),
      cut(12, "M94 125H190"),
      cut(10, "M94 90H190"),
      cut(10, "M94 160H190"),
      cut(10, "M142 90V160"),
    ],
  },
  "surface-pool": {
    label: "A pool with its lane ropes and starting blocks",
    shapes: [
      rect(78, 44, 128, 162, "shade-2", 8),
      rect(92, 72, 100, 120),
      cut(10, "M125.3 72V192"),
      cut(10, "M158.7 72V192"),
      rect(98, 52, 22, 14),
      rect(131, 52, 22, 14),
      rect(164, 52, 22, 14),
    ],
  },
  "surface-track": {
    label: "The bend of a running track",
    shapes: [lane(80, 62, "primary"), lane(57, 39, "shade-1"), lane(34, 16, "shade-2")],
  },
  "surface-apparatus": {
    label: "A balance beam",
    shapes: [
      rect(103, 104, 12, 56, "shade-1"),
      rect(169, 104, 12, 56, "shade-1"),
      rect(86, 158, 46, 12, "shade-1", 4),
      rect(152, 158, 46, 12, "shade-1", 4),
      rect(78, 84, 128, 22, "primary", 4),
    ],
  },
  // ── Subjects the walkthrough stories were missing ───────────────────────────────────────
  venue: {
    label: "A map pin",
    shapes: [
      oval(142, 194, 44, 10, "shade-1"),
      path(
        "M142 44C108 44 86 68 86 100C86 142 142 192 142 192C142 192 198 142 198 100C198 68 176 44 142 44Z",
      ),
      disc(142, 100, 22, "cutout"),
    ],
  },
  goal: {
    label: "A target",
    shapes: [disc(142, 125, 64), ring(12, 142, 125, 42), ring(12, 142, 125, 18)],
  },
  "signed-document": {
    label: "A signed page",
    shapes: [
      path("M86 44H164L198 78V206H86Z"),
      path("M164 44V78H198Z", "shade-2"),
      cut(12, "M106 80H146"),
      cut(12, "M106 108H178"),
      cut(12, "M106 136H178"),
      cut(
        10,
        "M106 182C112 162 120 162 126 178C132 192 140 190 146 176C150 166 156 168 160 178H180",
      ),
    ],
  },
  "access-log": {
    label: "An eye",
    shapes: [
      path("M78 125C104 60 180 60 206 125C180 190 104 190 78 125Z"),
      disc(142, 125, 30, "cutout"),
      disc(142, 125, 15),
    ],
  },
  "news-feed": {
    label: "A newspaper",
    shapes: [
      rect(170, 76, 36, 126, "shade-1", 6),
      rect(78, 56, 108, 146, "primary", 6),
      cut(16, "M94 84H170"),
      rect(94, 108, 34, 34, "cutout", 3),
      cut(10, "M138 113H170"),
      cut(10, "M138 137H170"),
      cut(10, "M94 162H170"),
      cut(10, "M94 184H150"),
    ],
  },
  // ── Performance reports (athlete, parent, coach) ────────────────────────────────────────
  "perf-boots": {
    label: "A pair of boots seen from above",
    shapes: [...boot("left"), ...boot("right")],
  },
  "perf-ball-speed": {
    label: "A ball with speed bars behind it",
    shapes: [
      rect(84, 84, 50, 14, "shade-1"),
      rect(78, 118, 40, 14, "shade-2"),
      rect(92, 152, 42, 14, "shade-1"),
      ...ball(160, 125, 46),
    ],
  },
  "perf-heart": {
    label: "A heart with a pulse line",
    shapes: [
      path(
        "M142 196L92 140C72 118 76 84 98 70C116 58 134 64 142 82C150 64 168 58 186 70C208 84 212 118 192 140Z",
      ),
      cut(12, "90,126 120,126 132,102 150,150 162,126 194,126"),
    ],
  },
  "perf-speed": {
    label: "A speed gauge",
    shapes: [
      path("M96.75 170.25A64 64 0 1 1 187.25 170.25L173.1 156.1A44 44 0 1 0 110.9 156.1Z"),
      path("M133 116L180 88L151 134Z", "shade-1"),
      disc(142, 125, 14, "shade-1"),
    ],
  },
  "perf-distance": {
    label: "A route from its start to its end",
    shapes: [
      path(
        "M100 62H166A35.5 35.5 0 0 1 166 133H116A19.5 19.5 0 0 0 116 172H184V188H116A35.5 35.5 0 0 1 116 117H166A19.5 19.5 0 0 0 166 78H100Z",
      ),
      disc(94, 70, 14, "shade-1"),
      disc(190, 180, 14, "shade-1"),
    ],
  },
  "perf-video": {
    label: "A video camera",
    shapes: [
      disc(104, 72, 24, "shade-1"),
      disc(104, 72, 8, "cutout"),
      disc(150, 72, 24, "shade-1"),
      disc(150, 72, 8, "cutout"),
      path("M168 122L206 100V176L168 154Z", "shade-1"),
      rect(78, 92, 96, 92, "primary", 10),
      path("M112 116L146 138L112 160Z", "cutout"),
    ],
  },
  "perf-match": {
    label: "A scoreboard",
    shapes: [
      rect(98, 160, 14, 44, "shade-1"),
      rect(172, 160, 14, 44, "shade-1"),
      rect(78, 62, 128, 100, "primary", 8),
      rect(92, 82, 36, 60, "cutout", 3),
      rect(156, 82, 36, 60, "cutout", 3),
      rect(136, 94, 12, 12, "cutout"),
      rect(136, 118, 12, 12, "cutout"),
    ],
  },
  // ── Academorix AI (the mark: speed bars trailing a ball; brand lime, never another hue) ─
  "ai-sidekick": {
    label: "The Academorix AI mark: a ball with three speed bars behind it",
    shapes: [
      rect(90, 82, 60, 18),
      rect(78, 116, 60, 18),
      rect(104, 150, 46, 18),
      disc(166, 125, 40),
    ],
  },
  "ai-credits": {
    label: "A meter with three of its four bars full",
    shapes: [
      rect(102, 44, 80, 162, "shade-2", 12),
      rect(114, 56, 56, 30, "cutout", 4),
      rect(114, 94, 56, 30, "primary", 4),
      rect(114, 132, 56, 30, "primary", 4),
      rect(114, 170, 56, 24, "primary", 4),
    ],
  },
  "ai-paused": {
    label: "The Academorix AI mark at rest: a ball with a pause sign",
    shapes: [
      rect(96, 188, 92, 12, "shade-1", 6),
      disc(142, 118, 62),
      rect(118, 92, 18, 52, "cutout"),
      rect(148, 92, 18, 52, "cutout"),
    ],
  },
} as const satisfies Record<string, IllustrationArt>;

export type BrandIllustrationName = keyof typeof ILLUSTRATION_ART;

export const ILLUSTRATION_NAMES = Object.keys(ILLUSTRATION_ART) as BrandIllustrationName[];

/** A tone per named part (`IllustrationShape.part`), e.g. `{ right: "shade-2" }` on `perf-boots`. */
export type IllustrationPartTones = Readonly<Record<string, IllustrationTone>>;

/**
 * The motif followed by the object: every shape of one illustration, in paint order. `parts`
 * repaints the filled shapes of a named part in another tone of the set (never a colour of the
 * screen's own); cut-outs keep theirs. The right-to-left mirror swaps the sides of the drawing,
 * not the names: the `left` part is then drawn on the right.
 */
export function illustrationShapes(
  name: BrandIllustrationName,
  parts?: IllustrationPartTones,
): readonly IllustrationShape[] {
  const object: readonly IllustrationShape[] = ILLUSTRATION_ART[name].shapes;
  if (!parts) return [...ILLUSTRATION_MOTIF, ...object];
  return [
    ...ILLUSTRATION_MOTIF,
    ...object.map((s) => {
      const tone = s.part && s.tone !== "cutout" ? parts[s.part] : undefined;
      return tone ? { ...s, tone } : s;
    }),
  ];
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
 * `mirrored` is the right-to-left drawing; `label` names it, otherwise it is `aria-hidden`;
 * `parts` repaints a named part (see `illustrationShapes`).
 */
export function illustrationSvg(
  name: BrandIllustrationName,
  o: {
    colours: Record<IllustrationToken, string>;
    panel?: boolean;
    mirrored?: boolean;
    label?: string;
    width?: number;
    parts?: IllustrationPartTones;
  },
): string {
  const { width: w, height: h } = ILLUSTRATION_CANVAS;
  const size = o.width ? ` width="${o.width}" height="${(o.width * h) / w}"` : "";
  const a11y = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  const body = illustrationShapes(name, o.parts)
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
