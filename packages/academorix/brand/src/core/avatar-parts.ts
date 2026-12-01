/**
 * The parts of the Academorix character avatars (owner decision, 2026-11-11; rule in
 * `apps/academorix/help/src/internal/standards/ui.md`, "Avatars"). One geometry, two looks: every part is a list of shapes
 * painted with a *material* (`skin`, `hair`, `kit` …); the style decides whether a material is a
 * soft radial gradient (`soft3d`) or one flat colour (`flat`). Nothing here is drawn twice, so a
 * part can never exist in one style and not the other.
 *
 * Canvas: 400 × 400, a head-and-shoulders bust. Head centre (200, 170), shoulders cut by the
 * bottom edge. `avatars.ts` turns these tables into SVG nodes; this file is data only.
 */

export type AvatarStyle = "soft3d" | "flat";
export const AVATAR_STYLE_NAMES: readonly AvatarStyle[] = ["soft3d", "flat"];

/** A colour family: the base colour with its highlight and its shadow. */
export interface AvatarTone {
  light: string;
  base: string;
  deep: string;
}

/**
 * Which colour family a shape wears. Resolved per character: `skin` is the chosen skin tone,
 * `hair` the chosen hair colour, `kit` the academy's colour, `trim` its contrast, `club` and
 * `clubTrim` the academy's primary and accent (the `club` colourway), `bg` the background. The
 * rest are fixed brand colours.
 */
export type AvatarFamily =
  | "skin"
  | "hair"
  | "garment"
  | "garment2"
  | "ink"
  | "light"
  | "accent"
  | "kit"
  | "trim"
  | "club"
  | "clubTrim"
  | "belt"
  | "bg";

/**
 * A material: a family (gradient in `soft3d`, base colour in `flat`), a family with a fixed
 * shade (`.light`, `.flat`, `.deep`: the same in both styles), or a literal `#rrggbb`.
 */
export type AvatarMaterial =
  | AvatarFamily
  | `${AvatarFamily}.${"light" | "flat" | "deep"}`
  | `#${string}`
  | "mouth"
  | "brow"
  | "shadow";

export type AvatarTag = "path" | "rect" | "circle" | "ellipse";

/** One shape of a part, before its colours are known. */
export interface AvatarSpec {
  tag: AvatarTag;
  attrs: Readonly<Record<string, string | number>>;
  fill?: AvatarMaterial;
  /** A round-capped line of width `sw` (cords, smiles, brows). */
  stroke?: AvatarMaterial;
  sw?: number;
  opacity?: number;
  evenodd?: boolean;
  transform?: string;
  /** Drawn in one style only (highlights and cast shadows belong to `soft3d`). */
  style?: AvatarStyle;
  /**
   * `full`: a fine detail, dropped under 40 px. `small`: its bolder stand-in, drawn only under
   * 40 px. Details are simplified at small sizes, never shrunk.
   */
  at?: "full" | "small";
}

type Extra = Pick<AvatarSpec, "opacity" | "evenodd" | "transform" | "style" | "at">;

export const P = (d: string, fill: AvatarMaterial, x: Extra = {}): AvatarSpec => ({
  tag: "path",
  attrs: { d },
  fill,
  ...x,
});
export const C = (
  cx: number,
  cy: number,
  r: number,
  fill: AvatarMaterial,
  x: Extra = {},
): AvatarSpec => ({ tag: "circle", attrs: { cx, cy, r }, fill, ...x });
export const E = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: AvatarMaterial,
  x: Extra = {},
): AvatarSpec => ({ tag: "ellipse", attrs: { cx, cy, rx, ry }, fill, ...x });
export const R = (
  x: number,
  y: number,
  width: number,
  height: number,
  rx: number,
  fill: AvatarMaterial,
  extra: Extra = {},
): AvatarSpec => ({ tag: "rect", attrs: { x, y, width, height, rx }, fill, ...extra });
/** A round-capped line. */
export const L = (d: string, stroke: AvatarMaterial, sw: number, x: Extra = {}): AvatarSpec => ({
  tag: "path",
  attrs: { d },
  stroke,
  sw,
  ...x,
});

const FULL = { at: "full" } as const;
const SMALL = { at: "small" } as const;
const SOFT = { style: "soft3d" } as const;
const SOFT_FULL = { style: "soft3d", at: "full" } as const;

// ── Colour ───────────────────────────────────────────────────────────────────────────────────

function channels(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

/** `a` moved `t` (0 to 1) of the way to `b`, in sRGB. */
export function mixHex(a: string, b: string, t: number): string {
  const [x, y] = [channels(a), channels(b)];
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** WCAG relative luminance of an sRGB hex colour. */
export function hexLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const tone = (base: string, light = 0.34, deep = 0.3): AvatarTone => ({
  light: mixHex(base, "#ffffff", light),
  base,
  deep: mixHex(base, "#0b1407", deep),
});

/** Fixed brand families. One set for light and dark: an avatar is a brand mark, like the logo. */
export const AVATAR_FIXED_TONES = {
  garment: { light: "#3f7a26", base: "#24501a", deep: "#12290c" },
  garment2: { light: "#62a330", base: "#3a7411", deep: "#234a0a" },
  ink: { light: "#3a4a2c", base: "#1a2213", deep: "#0b1007" },
  light: { light: "#ffffff", base: "#f4f7ec", deep: "#c9d1b8" },
  accent: { light: "#e6ffb5", base: "#b8f34d", deep: "#86c92c" },
} as const satisfies Record<string, AvatarTone>;

export type AvatarSkin = "s1" | "s2" | "s3" | "s4" | "s5" | "s6";

/** Six skin tones, each a flat colour and its shaded pair; `mouth` keeps the smile readable. */
export const AVATAR_SKINS: Readonly<Record<AvatarSkin, AvatarTone & { mouth: string }>> = {
  s1: { light: "#ffeede", base: "#f6d2b4", deep: "#d9a683", mouth: "#8a3a2c" },
  s2: { light: "#ffd9b8", base: "#e8ae83", deep: "#c4875c", mouth: "#7a2f22" },
  s3: { light: "#f0c193", base: "#d29a66", deep: "#ad7545", mouth: "#6b281c" },
  s4: { light: "#d7a074", base: "#b57a4c", deep: "#8f5a32", mouth: "#531c13" },
  s5: { light: "#b88258", base: "#935e3a", deep: "#6e4226", mouth: "#3a130c" },
  s6: { light: "#95654a", base: "#734832", deep: "#52301f", mouth: "#260b06" },
};
export const AVATAR_SKIN_NAMES = Object.keys(AVATAR_SKINS) as AvatarSkin[];

export type AvatarHairTone = "black" | "espresso" | "brown" | "auburn" | "blonde" | "grey";

export const AVATAR_HAIR_TONES: Readonly<Record<AvatarHairTone, AvatarTone>> = {
  black: { light: "#453c33", base: "#1c1713", deep: "#090705" },
  espresso: { light: "#6a4630", base: "#3f2718", deep: "#25150b" },
  brown: { light: "#96683f", base: "#6f4725", deep: "#4a2d15" },
  auburn: { light: "#b96a44", base: "#8f4422", deep: "#5f2912" },
  blonde: { light: "#f3d182", base: "#d9a441", deep: "#ab7b25" },
  grey: { light: "#d6d6d1", base: "#a9aaa4", deep: "#7c7d77" },
};
export const AVATAR_HAIR_TONE_NAMES = Object.keys(AVATAR_HAIR_TONES) as AvatarHairTone[];

export type AvatarBackground = "volt" | "mint" | "sky" | "sand" | "coral" | "lilac";

/** Backgrounds: `light` → `deep` is the `soft3d` glow, `base` the flat fill. */
export const AVATAR_BACKGROUNDS: Readonly<Record<AvatarBackground, AvatarTone>> = {
  volt: { light: "#e6ffb5", base: "#b8f34d", deep: "#9fe23e" },
  mint: { light: "#f2ffe2", base: "#cdefa8", deep: "#b4e08a" },
  sky: { light: "#e6f4ff", base: "#bfe0fa", deep: "#9ccbf2" },
  sand: { light: "#fff4dc", base: "#f7ddb0", deep: "#ebc98f" },
  coral: { light: "#ffe7df", base: "#f9c4b3", deep: "#f2a892" },
  lilac: { light: "#f1e9ff", base: "#d9caf7", deep: "#c2aef0" },
};
export const AVATAR_BACKGROUND_NAMES = Object.keys(AVATAR_BACKGROUNDS) as AvatarBackground[];

export type AvatarBelt = "white" | "yellow" | "orange" | "green" | "blue" | "brown" | "black";

export const AVATAR_BELTS: Readonly<Record<AvatarBelt, AvatarTone>> = {
  white: { light: "#ffffff", base: "#eef1e4", deep: "#bcc4aa" },
  yellow: tone("#f2c230"),
  orange: tone("#f08a24"),
  green: tone("#2f9e44"),
  blue: tone("#2b6cb0"),
  brown: tone("#7a4a22"),
  black: { light: "#453c33", base: "#1c1713", deep: "#090705" },
};
export const AVATAR_BELT_NAMES = Object.keys(AVATAR_BELTS) as AvatarBelt[];

/** The kit colour an academy has not set: the brand's mid green. */
export const AVATAR_KIT_DEFAULT = "#3a7411";

export interface AvatarKitPalette {
  kit: AvatarTone;
  trim: AvatarTone;
}

/**
 * The kit colours from an academy's brand colour. Anything that is not `#rgb` / `#rrggbb` is
 * the default green. The trim is chalk on a dark kit and ink on a light one.
 */
export function avatarKitPalette(colour?: string | null): AvatarKitPalette {
  const ok = typeof colour === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(colour);
  const base = mixHex(ok ? colour : AVATAR_KIT_DEFAULT, "#000000", 0);
  const dark = hexLuminance(base) < 0.4;
  return {
    kit: {
      light: mixHex(base, "#ffffff", 0.36),
      base,
      deep: mixHex(base, "#0b1407", 0.34),
    },
    trim: dark ? AVATAR_FIXED_TONES.light : AVATAR_FIXED_TONES.ink,
  };
}

/** True for `#rgb` / `#rrggbb` only: nothing else is ever put into a drawing. */
export const isAvatarHex = (colour: unknown): colour is string =>
  typeof colour === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(colour);

/** The WCAG contrast ratio of two sRGB hex colours (1 to 21). */
export function hexContrast(a: string, b: string): number {
  const [x, y] = [hexLuminance(a), hexLuminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * The `club` colourway's two families: the academy's primary as the kit body (shaded like the
 * home kit) and its accent as the trim. Both must be hex (`colourwayColours` checks them first).
 */
export function avatarClubPalette(primary: string, accent: string): AvatarKitPalette {
  const base = mixHex(primary, "#000000", 0);
  return {
    kit: { light: mixHex(base, "#ffffff", 0.36), base, deep: mixHex(base, "#0b1407", 0.34) },
    trim: tone(mixHex(accent, "#000000", 0)),
  };
}

// ── Heads ────────────────────────────────────────────────────────────────────────────────────

export type AvatarHead = "round" | "oval" | "square" | "taper";

interface HeadDef {
  shape: AvatarSpec;
  /** Ear centres: this far from the middle, at this height. */
  ear: { dx: number; y: number };
}

export const AVATAR_HEADS: Readonly<Record<AvatarHead, HeadDef>> = {
  round: { shape: C(200, 170, 82, "skin"), ear: { dx: 80, y: 178 } },
  oval: { shape: E(200, 172, 74, 86, "skin"), ear: { dx: 73, y: 178 } },
  square: { shape: R(120, 88, 160, 166, 66, "skin"), ear: { dx: 80, y: 178 } },
  taper: {
    shape: P(
      "M118 158C118 110 154 88 200 88C246 88 282 110 282 158C282 196 264 228 238 246C224 257 176 257 162 246C136 228 118 196 118 158Z",
      "skin",
    ),
    ear: { dx: 80, y: 174 },
  },
};
export const AVATAR_HEAD_NAMES = Object.keys(AVATAR_HEADS) as AvatarHead[];

export const AVATAR_NECK: readonly AvatarSpec[] = [
  R(172, 232, 56, 72, 26, "skin.deep"),
  E(200, 250, 42, 13, "#3a1d0c", { opacity: 0.22, style: "soft3d" }),
];

/** What every face has before its expression: a forehead highlight and cheeks (`soft3d`). */
export const AVATAR_FACE_SHADING: readonly AvatarSpec[] = [
  E(168, 128, 34, 21, "#ffffff", { opacity: 0.2, ...SOFT_FULL }),
  E(148, 200, 15, 9, "#f08a7a", { opacity: 0.34, ...SOFT_FULL }),
  E(252, 200, 15, 9, "#f08a7a", { opacity: 0.34, ...SOFT_FULL }),
];

// ── Expressions ──────────────────────────────────────────────────────────────────────────────

export type AvatarExpression = "smile" | "grin" | "calm" | "wink";

const EYE = "#1b140f";
const eye = (cx: number): AvatarSpec[] => [
  E(cx, 174, 9, 12, EYE, FULL),
  C(cx + 3, 169, 3.2, "#ffffff", FULL),
  E(cx, 175, 12, 15, EYE, SMALL),
];
const brow = (d: string): AvatarSpec => L(d, "brow", 4.5, { opacity: 0.8, at: "full" });
const BROWS = [brow("M154 149Q169 141 184 147"), brow("M216 147Q231 141 246 149")];
const mouthLine = (d: string): AvatarSpec[] => [L(d, "mouth", 7, FULL), L(d, "mouth", 12, SMALL)];

export const AVATAR_EXPRESSIONS: Readonly<Record<AvatarExpression, readonly AvatarSpec[]>> = {
  smile: [...eye(170), ...eye(230), ...BROWS, ...mouthLine("M170 208Q200 236 230 208")],
  grin: [
    ...eye(170),
    ...eye(230),
    brow("M154 146Q169 137 184 144"),
    brow("M216 144Q231 137 246 146"),
    P("M164 204Q200 214 236 204Q232 242 200 242Q168 242 164 204Z", "mouth"),
    P("M172 207.5Q200 215 228 207.5L226 218Q200 224 174 218Z", "#ffffff"),
  ],
  calm: [
    ...eye(170),
    ...eye(230),
    brow("M155 150Q169 146 183 149"),
    brow("M217 149Q231 146 245 150"),
    ...mouthLine("M180 212Q200 225 220 212"),
  ],
  wink: [
    ...eye(170),
    L("M217 178Q230 165 243 178", EYE, 7, FULL),
    L("M216 179Q230 164 244 179", EYE, 11, SMALL),
    brow("M154 149Q169 141 184 147"),
    brow("M216 151Q231 146 246 152"),
    ...mouthLine("M172 206Q202 236 230 204"),
  ],
};
export const AVATAR_EXPRESSION_NAMES = Object.keys(AVATAR_EXPRESSIONS) as AvatarExpression[];

// ── Hair and headwear ────────────────────────────────────────────────────────────────────────

export type AvatarHair =
  | "short"
  | "crop"
  | "fade"
  | "curly"
  | "afro"
  | "side-part"
  | "long-straight"
  | "long-wavy"
  | "bob"
  | "bun"
  | "ponytail"
  | "braids"
  | "bald"
  | "cap"
  | "hijab"
  | "hijab-light"
  | "headband"
  | "swim-cap";

const n1 = (v: number) => Math.round(v * 10) / 10;

/** Hair over the top of the head: from `low` at the temples up to `top`, hairline at `line`. */
const crown = (top: number, low: number, line: number, w = 86): string =>
  `M${200 - w} ${low}C${196 - w} ${top + 30} ${156} ${top} 200 ${top}` +
  `C244 ${top} ${204 + w} ${top + 30} ${200 + w} ${low}` +
  `C${188 + w * 0.7} ${line + 10} 240 ${line} 200 ${line}` +
  `C160 ${line} ${212 - w * 0.7} ${line + 10} ${200 - w} ${low}Z`;

/**
 * A scalloped outline (curls, an afro): bumps along an ellipse from angle `from` to `to`
 * (degrees, clockwise, 0 = right), closed with a straight line behind the head.
 */
function scallop(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
  bumps: number,
): string {
  const at = (i: number): [number, number] => {
    const a = ((from + ((to - from) * i) / bumps) * Math.PI) / 180;
    return [n1(cx + rx * Math.cos(a)), n1(cy + ry * Math.sin(a))];
  };
  let [px, py] = at(0);
  let d = `M${px} ${py}`;
  for (let i = 1; i <= bumps; i++) {
    const [x, y] = at(i);
    const r = n1(Math.hypot(x - px, y - py) * 0.56);
    d += `A${r} ${r} 0 0 1 ${x} ${y}`;
    [px, py] = [x, y];
  }
  return `${d}Z`;
}

const braid = (x: number, lean: number): AvatarSpec[] => [
  ...[0, 1, 2, 3, 4, 5].map((i) =>
    E(x + (i % 2 ? lean : -lean), 200 + i * 25, 20, 19, i % 2 ? "hair.flat" : "hair.deep"),
  ),
  R(x - 13, 338, 26, 14, 6, "accent.flat"),
];

const HIJAB_DRAPE =
  "M200 50C138 50 98 96 98 162C98 216 102 262 108 298C114 328 150 346 200 346C250 346 286 328 292 298C298 262 302 216 302 162C302 96 262 50 200 50Z" +
  "M200 98C240 98 268 132 268 178C268 226 240 258 200 258C160 258 132 226 132 178C132 132 160 98 200 98Z";
const hijab = (family: "garment" | "light"): { back: AvatarSpec[]; front: AvatarSpec[] } => ({
  back: [],
  front: [
    P(HIJAB_DRAPE, family, { evenodd: true }),
    // The under-scarf band and one fold, so the drape reads as cloth.
    L("M138 148C150 114 174 100 200 100C226 100 250 114 262 148", `${family}.deep`, 9, {
      opacity: 0.55,
    }),
    L("M128 262C146 300 172 318 204 322", `${family}.deep`, 7, { opacity: 0.45, at: "full" }),
    E(160, 78, 44, 16, "#ffffff", { opacity: 0.14, ...SOFT_FULL }),
  ],
});

/** `back` is painted behind the neck and head, `front` over the face. */
export const AVATAR_HAIR: Readonly<
  Record<AvatarHair, { back: readonly AvatarSpec[]; front: readonly AvatarSpec[] }>
> = {
  short: { back: [], front: [P(crown(62, 152, 118), "hair")] },
  crop: {
    back: [],
    front: [
      P(
        "M116 150V126C116 92 152 68 200 68C248 68 284 92 284 126V150C270 134 240 128 200 128C160 128 130 134 116 150Z",
        "hair",
      ),
    ],
  },
  fade: {
    back: [],
    front: [
      P("M116 152C112 122 122 98 140 84L140 120C128 128 120 140 116 152Z", "hair.flat", {
        opacity: 0.42,
      }),
      P("M284 152C288 122 278 98 260 84L260 120C272 128 280 140 284 152Z", "hair.flat", {
        opacity: 0.42,
      }),
      P(
        "M130 122C128 84 160 62 200 62C240 62 272 84 270 122C252 110 228 106 200 106C172 106 148 110 130 122Z",
        "hair",
      ),
    ],
  },
  curly: {
    back: [P(scallop(200, 146, 98, 88, 150, 390, 11), "hair")],
    front: [
      P(crown(66, 150, 112), "hair.flat"),
      C(146, 118, 19, "hair.flat"),
      C(182, 112, 21, "hair.flat"),
      C(220, 112, 21, "hair.flat"),
      C(255, 118, 19, "hair.flat"),
    ],
  },
  afro: {
    back: [P(scallop(200, 142, 120, 108, 148, 392, 12), "hair")],
    front: [P(crown(74, 150, 122), "hair.flat")],
  },
  "side-part": {
    back: [],
    front: [
      P(
        "M114 156C104 96 146 62 204 62C256 62 294 96 286 156C282 138 272 124 258 116C226 136 168 134 136 118C124 128 116 142 114 156Z",
        "hair",
      ),
    ],
  },
  "long-straight": {
    back: [
      P(
        "M104 330V150C104 92 146 60 200 60C254 60 296 92 296 150V330C296 344 286 352 272 352H128C114 352 104 344 104 330Z",
        "hair",
      ),
    ],
    front: [
      P(
        "M114 162C108 96 150 62 200 62C250 62 292 96 286 162C278 128 244 108 200 98C156 108 122 128 114 162Z",
        "hair.flat",
      ),
    ],
  },
  "long-wavy": {
    back: [
      P(
        "M100 150C100 92 144 60 200 60C256 60 300 92 300 150C300 180 314 196 306 224C300 248 318 268 308 296C302 318 314 334 302 352H98C86 334 98 318 92 296C82 268 100 248 94 224C86 196 100 180 100 150Z",
        "hair",
      ),
    ],
    front: [
      P(
        "M114 160C104 96 146 62 204 62C256 62 294 96 286 160C282 140 272 126 258 118C226 138 168 136 136 120C124 130 116 144 114 160Z",
        "hair.flat",
      ),
    ],
  },
  bob: {
    back: [
      P(
        "M100 244V150C100 92 144 60 200 60C256 60 300 92 300 150V244C300 262 288 272 272 272H128C112 272 100 262 100 244Z",
        "hair",
      ),
    ],
    front: [
      P(
        "M118 152V132C118 92 152 66 200 66C248 66 282 92 282 132V152C262 140 236 136 200 136C164 136 138 140 118 152Z",
        "hair.flat",
      ),
    ],
  },
  bun: { back: [C(200, 60, 33, "hair")], front: [P(crown(68, 150, 112), "hair")] },
  ponytail: {
    back: [
      P("M258 92C312 98 338 150 332 214C328 252 312 280 288 294C298 254 292 206 262 168Z", "hair"),
    ],
    front: [P(crown(68, 150, 112), "hair")],
  },
  braids: {
    back: [...braid(104, 4), ...braid(296, -4)],
    front: [
      P(
        "M114 164C108 96 150 62 200 62C250 62 292 96 286 164C278 130 244 110 200 100C156 110 122 130 114 164Z",
        "hair",
      ),
    ],
  },
  bald: { back: [], front: [] },
  cap: {
    back: [],
    front: [
      P("M116 150C112 86 156 58 200 58C244 58 288 86 284 150C258 132 142 132 116 150Z", "ink"),
      P("M168 74C182 64 218 64 232 74L226 128C212 122 188 122 174 128Z", "accent"),
      L("M200 66V124", "accent.deep", 3, { opacity: 0.5, at: "full" }),
      E(170, 92, 40, 16, "#ffffff", { opacity: 0.12, ...SOFT_FULL }),
      P(
        "M104 150C150 124 250 124 296 150C300 162 292 170 280 168C240 150 160 150 120 168C108 170 100 162 104 150Z",
        "accent.deep",
      ),
      P("M110 151C154 130 246 130 290 151C246 137 154 137 110 151Z", "accent.light", {
        opacity: 0.7,
        ...SOFT_FULL,
      }),
    ],
  },
  hijab: hijab("garment"),
  "hijab-light": hijab("light"),
  headband: {
    back: [],
    front: [
      P(crown(56, 150, 104), "hair"),
      P(
        "M116 146C128 118 160 104 200 104C240 104 272 118 284 146L286 124C272 98 240 84 200 84C160 84 128 98 114 124Z",
        "accent",
      ),
    ],
  },
  "swim-cap": {
    back: [],
    front: [
      P("M114 166C104 98 148 62 200 62C252 62 296 98 286 166C262 138 138 138 114 166Z", "kit"),
      P("M190 63C196 62 204 62 210 63L214 142C206 141 194 141 186 142Z", "trim.flat"),
      E(166, 92, 40, 17, "#ffffff", { opacity: 0.22, ...SOFT_FULL }),
      // Goggles pushed up on the cap.
      L("M118 134C150 114 250 114 282 134", "ink.flat", 7, FULL),
      R(146, 110, 44, 28, 13, "ink.flat", FULL),
      R(210, 110, 44, 28, 13, "ink.flat", FULL),
      R(153, 116, 30, 16, 8, "#9fd8f5", FULL),
      R(217, 116, 30, 16, 8, "#9fd8f5", FULL),
    ],
  },
};
export const AVATAR_HAIR_NAMES = Object.keys(AVATAR_HAIR) as AvatarHair[];

/** Hair ids that cover the hair: the hair colour does not show. */
export const AVATAR_HEADWEAR: readonly AvatarHair[] = [
  "bald",
  "cap",
  "hijab",
  "hijab-light",
  "swim-cap",
];

// ── Facial hair and glasses (adult roles only; `@academorix/domain` enforces who) ────────────

export type AvatarBeard = "full" | "stubble" | "moustache";

const BEARD =
  "M122 184C124 236 158 264 200 264C242 264 276 236 278 184C272 198 262 206 250 206C246 228 226 242 200 242C174 242 154 228 150 206C138 206 128 198 122 184Z";

export const AVATAR_BEARDS: Readonly<Record<AvatarBeard, readonly AvatarSpec[]>> = {
  full: [P(BEARD, "hair.flat")],
  stubble: [P(BEARD, "hair.flat", { opacity: 0.3 })],
  moustache: [
    P(
      "M166 201C176 189 192 189 200 196C208 189 224 189 234 201C222 207 208 207 200 202C192 207 178 207 166 201Z",
      "hair.flat",
    ),
  ],
};
export const AVATAR_BEARD_NAMES = Object.keys(AVATAR_BEARDS) as AvatarBeard[];

export type AvatarGlasses = "round" | "square";

const BRIDGE = L("M194 174Q200 168 206 174", "ink.flat", 6);
export const AVATAR_GLASSES: Readonly<Record<AvatarGlasses, readonly AvatarSpec[]>> = {
  round: [
    C(170, 176, 24, "#ffffff", { opacity: 0.2 }),
    C(230, 176, 24, "#ffffff", { opacity: 0.2 }),
    { tag: "circle", attrs: { cx: 170, cy: 176, r: 24 }, stroke: "ink.flat", sw: 6 },
    { tag: "circle", attrs: { cx: 230, cy: 176, r: 24 }, stroke: "ink.flat", sw: 6 },
    BRIDGE,
  ],
  square: [
    R(144, 155, 50, 42, 12, "#ffffff", { opacity: 0.2 }),
    R(206, 155, 50, 42, 12, "#ffffff", { opacity: 0.2 }),
    {
      tag: "rect",
      attrs: { x: 144, y: 155, width: 50, height: 42, rx: 12 },
      stroke: "ink.flat",
      sw: 6,
    },
    {
      tag: "rect",
      attrs: { x: 206, y: 155, width: 50, height: 42, rx: 12 },
      stroke: "ink.flat",
      sw: 6,
    },
    BRIDGE,
  ],
};
export const AVATAR_GLASSES_NAMES = Object.keys(AVATAR_GLASSES) as AvatarGlasses[];

// ── Outfits ──────────────────────────────────────────────────────────────────────────────────

/** Adult shoulders, and the narrower ones an athlete has. */
const ADULT = "M52 400C52 318 118 286 200 286C282 286 348 318 348 400Z";
const YOUNG = "M72 400C72 326 128 292 200 292C272 292 328 326 328 400Z";

export interface AvatarOutfitDef {
  /** Under the neck: the body and anything behind it. */
  base: readonly AvatarSpec[];
  /** Over the neck, under the head: collars and necklines. */
  collar: readonly AvatarSpec[];
  /** Over everything: the item that says who this is (whistle, lanyard, badge, belt). */
  over: readonly AvatarSpec[];
}

export type AvatarRoleOutfit = "coach" | "guardian" | "admin" | "medical" | "owner";

const POLO_COLLAR = (fill: AvatarMaterial, y = 0): AvatarSpec[] => [
  P(`M166 ${286 + y}L200 ${316 + y}L182 ${348 + y}L148 ${300 + y}Z`, fill),
  P(`M234 ${286 + y}L200 ${316 + y}L218 ${348 + y}L252 ${300 + y}Z`, fill),
];
const CREW = (fill: AvatarMaterial, y = 0): AvatarSpec =>
  P(
    `M160 ${292 + y}C170 ${322 + y} 230 ${322 + y} 240 ${292 + y}L228 ${286 + y}C220 ${306 + y} 180 ${306 + y} 172 ${286 + y}Z`,
    fill,
  );
const VNECK = (fill: AvatarMaterial, y = 0): AvatarSpec =>
  P(
    `M160 ${292 + y}L200 ${342 + y}L240 ${292 + y}L226 ${286 + y}L200 ${320 + y}L174 ${286 + y}Z`,
    fill,
  );

const WHISTLE_TURN = "rotate(-14 208 352)";
const WHISTLE: AvatarSpec[] = [
  L("M152 298C160 322 176 338 194 346", "accent.flat", 6),
  L("M248 298C244 320 232 334 220 344", "accent.flat", 6),
  R(184, 336, 56, 26, 13, "light", { transform: WHISTLE_TURN }),
  C(198, 349, 15, "light", { transform: WHISTLE_TURN }),
  C(198, 349, 6, "garment.deep", { transform: WHISTLE_TURN }),
  E(216, 342, 14, 3.5, "#ffffff", { opacity: 0.6, transform: WHISTLE_TURN, ...SOFT_FULL }),
];

/** The role is the outfit, never the face. */
export const AVATAR_ROLE_OUTFITS: Readonly<Record<AvatarRoleOutfit, AvatarOutfitDef>> = {
  // A track top with an open collar and a whistle on a cord.
  coach: {
    base: [P(ADULT, "garment")],
    collar: [
      P("M150 292L200 344L250 292L232 284L200 316L168 284Z", "light.flat"),
      P("M168 284L200 316L232 284L226 300L200 328L174 300Z", "#0b1407", {
        opacity: 0.16,
        style: "soft3d",
      }),
    ],
    over: WHISTLE,
  },
  // A polo shirt with a wide collar.
  guardian: {
    base: [P(ADULT, "garment2")],
    collar: [
      R(193, 314, 14, 64, 5, "garment2.deep"),
      C(200, 344, 4, "light.flat", FULL),
      C(200, 364, 4, "light.flat", FULL),
      ...POLO_COLLAR("light.flat"),
    ],
    over: [],
  },
  // Front desk and office staff: a lanyard with its card.
  admin: {
    base: [P(ADULT, "ink")],
    collar: [CREW("ink.light")],
    over: [
      L("M160 298L193 330", "accent.flat", 7),
      L("M240 298L207 330", "accent.flat", 7),
      R(172, 324, 56, 50, 9, "light"),
      R(181, 333, 38, 9, 4.5, "accent.deep"),
      C(200, 358, 8, "ink.light", FULL),
    ],
  },
  // A light tunic with a cross badge.
  medical: {
    base: [P(ADULT, "light")],
    collar: [
      P("M170 290L200 336L230 290Z", "skin.deep"),
      L("M166 288L200 340L234 288", "light.deep", 8),
    ],
    over: [
      R(236, 322, 54, 54, 14, "accent"),
      R(257, 331, 12, 36, 3, "garment.flat"),
      R(245, 343, 36, 12, 3, "garment.flat"),
    ],
  },
  // A jacket over a shirt, with a crest pin.
  owner: {
    base: [P(ADULT, "ink")],
    collar: [
      P("M162 288L200 358L238 288Z", "light.flat"),
      P("M162 288L200 358L178 380L138 302Z", "ink.light"),
      P("M238 288L200 358L222 380L262 302Z", "ink.light"),
    ],
    over: [
      P("M250 328H288V350C288 364 277 373 269 377C261 373 250 364 250 350Z", "accent"),
      C(269, 349, 6, "garment.flat", FULL),
    ],
  },
};
export const AVATAR_ROLE_OUTFIT_NAMES = Object.keys(AVATAR_ROLE_OUTFITS) as AvatarRoleOutfit[];

export type AvatarKit =
  | "football"
  | "swimming"
  | "tennis"
  | "basketball"
  | "martial-arts"
  | "volleyball"
  | "handball"
  | "padel"
  | "athletics"
  | "gymnastics"
  | "training"
  | "fitness";

/** A family a kit can be drawn in (its body or its trim). */
export type AvatarKitPart = "kit" | "trim" | "light" | "garment" | "ink" | "club" | "clubTrim";
type Body = AvatarKitPart;
const deep = (f: Body): AvatarMaterial => `${f}.deep`;

/**
 * An athlete's top per sport family, drawn in a body colour `K` and a trim `T` (the colourway
 * decides which families those are). All on the narrower shoulders.
 */
export const AVATAR_KITS: Readonly<Record<AvatarKit, (K: Body, T: Body) => AvatarOutfitDef>> = {
  // Team shirt: V collar and shoulder stripes.
  football: (K, T) => ({
    base: [
      P(YOUNG, K),
      P("M92 344C106 322 126 308 150 300L158 314C138 322 122 334 110 352Z", `${T}.flat`),
      P("M308 344C294 322 274 308 250 300L242 314C262 322 278 334 290 352Z", `${T}.flat`),
    ],
    collar: [VNECK(`${T}.flat`)],
    over: [],
  }),
  // Racing suit: bare shoulders, narrow straps, a wave across the chest.
  swimming: (K, T) => ({
    base: [
      P(YOUNG, "skin"),
      P(
        "M126 400V372C126 346 150 326 164 302C170 326 182 340 200 340C218 340 230 326 236 302C250 326 274 346 274 372V400Z",
        K,
      ),
    ],
    collar: [],
    over: [L("M134 376C156 362 176 388 200 376C224 362 244 388 266 376", `${T}.flat`, 9)],
  }),
  // Collared shirt with a placket.
  tennis: (K, T) => ({
    base: [P(YOUNG, K)],
    collar: [
      R(193, 318, 14, 58, 5, deep(K)),
      C(200, 346, 4, `${T}.flat`, FULL),
      C(200, 364, 4, `${T}.flat`, FULL),
      ...POLO_COLLAR(`${T}.flat`, 4),
    ],
    over: [],
  }),
  // Sleeveless jersey: wide armholes with piping and a chest band.
  basketball: (K, T) => ({
    base: [
      P(YOUNG, "skin"),
      P(
        "M108 400V360C108 334 128 312 152 300C158 334 176 350 200 350C224 350 242 334 248 300C272 312 292 334 292 360V400Z",
        K,
      ),
    ],
    collar: [],
    over: [
      L("M152 302C158 334 176 350 200 350C224 350 242 334 248 302", `${T}.flat`, 9),
      L("M150 303C127 314 109 335 109 360V396", `${T}.flat`, 7, FULL),
      L("M250 303C273 314 291 335 291 360V396", `${T}.flat`, 7, FULL),
      R(112, 372, 176, 14, 0, `${T}.flat`, { opacity: 0.9 }),
    ],
  }),
  // Gi: crossed lapels and a belt in the grade's colour.
  "martial-arts": () => ({
    base: [P(YOUNG, "light")],
    collar: [
      P("M172 296L200 338L228 296Z", "skin.deep"),
      P("M244 292L262 304L212 388L190 366Z", "light.deep"),
      P("M156 292L138 304L196 400H232Z", "light.flat"),
      L("M156 292L232 400", "light.deep", 5, FULL),
    ],
    over: [P("M79 360H321L326 386H74Z", "belt"), R(184, 355, 32, 36, 8, "belt.deep")],
  }),
  // Crew neck with contrasting side panels.
  volleyball: (K, T) => ({
    base: [
      P(YOUNG, K),
      P("M72 400C72 370 78 348 92 328L132 400Z", `${T}.flat`),
      P("M328 400C328 370 322 348 308 328L268 400Z", `${T}.flat`),
    ],
    collar: [CREW(`${T}.flat`, 4)],
    over: [],
  }),
  // Crew neck with a sash from the shoulder.
  handball: (K, T) => ({
    base: [P(YOUNG, K), P("M110 320L150 300L292 400H220Z", `${T}.flat`)],
    collar: [CREW(deep(K), 4)],
    over: [],
  }),
  // V neck with a chest band.
  padel: (K, T) => ({
    base: [P(YOUNG, K), P("M82 352H318L324 370H76Z", `${T}.flat`)],
    collar: [VNECK(deep(K))],
    over: [],
  }),
  // Singlet with a bib.
  athletics: (K, T) => ({
    base: [
      P(YOUNG, "skin"),
      P(
        "M122 400V366C122 340 140 318 160 304C164 336 180 352 200 352C220 352 236 336 240 304C260 318 278 340 278 366V400Z",
        K,
      ),
    ],
    collar: [],
    over: [
      R(160, 362, 80, 38, 6, "light.flat"),
      L("M176 378H224", "ink.flat", 6, FULL),
      L("M176 391H208", "ink.flat", 6, FULL),
      L("M160 305C164 336 180 352 200 352C220 352 236 336 240 305", `${T}.flat`, 7, FULL),
    ],
  }),
  // High neck, a sweeping colour block and a sparkle.
  gymnastics: (K, T) => ({
    base: [
      P(YOUNG, K),
      P("M200 292C128 292 72 326 72 400H156C156 350 172 312 200 292Z", `${T}.flat`),
    ],
    collar: [R(168, 280, 64, 24, 11, deep(K))],
    over: [
      P("M262 328L268 346L286 352L268 358L262 376L256 358L238 352L256 346Z", "accent.light", FULL),
    ],
  }),
  // The generic training top: crew neck and raglan seams.
  training: (K, T) => ({
    base: [P(YOUNG, K)],
    collar: [CREW(`${T}.flat`, 4)],
    over: [L("M166 300L112 356", deep(K), 6, FULL), L("M234 300L288 356", deep(K), 6, FULL)],
  }),
  // Fitness and strength: a hooded top with drawstrings.
  fitness: (K, T) => ({
    base: [P("M132 308C126 258 162 238 200 238C238 238 274 258 268 308Z", deep(K)), P(YOUNG, K)],
    collar: [P("M164 292C174 326 226 326 236 292L224 286C218 308 182 308 176 286Z", deep(K))],
    over: [
      L("M184 320V354", `${T}.flat`, 6),
      L("M216 320V354", `${T}.flat`, 6),
      C(184, 358, 5, `${T}.flat`, FULL),
      C(216, 358, 5, `${T}.flat`, FULL),
    ],
  }),
};
export const AVATAR_KIT_NAMES = Object.keys(AVATAR_KITS) as AvatarKit[];

/**
 * Which colours a kit is drawn in: body, then trim. `club` is the academy's own pair (its theme's
 * primary as the body, its accent as the trim) and has no fixed pair: `colourwayColours` resolves it.
 */
export type AvatarColourway = "home" | "away" | "third" | "club";
/** The colourways drawn in a fixed pair of families. */
export type AvatarFixedColourway = Exclude<AvatarColourway, "club">;
export const AVATAR_COLOURWAYS: Readonly<Record<AvatarFixedColourway, readonly [Body, Body]>> = {
  home: ["kit", "trim"],
  away: ["light", "kit"],
  third: ["ink", "kit"],
};
export const AVATAR_COLOURWAY_NAMES: readonly AvatarColourway[] = [
  ...(Object.keys(AVATAR_COLOURWAYS) as AvatarFixedColourway[]),
  "club",
];

/** Below this contrast (body against trim, body against the ground) a club kit is drawn as home. */
export const AVATAR_CLUB_MIN_CONTRAST = 3;

/**
 * The academy's colours for the `club` colourway, read from the tenant theme the app already loads
 * (`GET /tenancy/theme`, converted to hex by the app), never from a request field.
 */
export interface AvatarClubTheme {
  /** The theme's primary, `#rgb` / `#rrggbb`; null when the academy has not set one. */
  primary: string | null;
  /** The theme's accent, `#rgb` / `#rrggbb`; null when the academy has not set one. */
  accent: string | null;
  /** The academy setting `avatars.kitsInOurColours` (default on). Off draws the home kit. */
  enabled?: boolean;
}

/** What a colourway is drawn in. */
export interface AvatarKitColours {
  /** The colourway drawn: `club` that cannot be drawn falls back to `home`. */
  colourway: AvatarColourway;
  /** The families: body, then trim. */
  parts: readonly [AvatarKitPart, AvatarKitPart];
  /** `club` only: the academy's body and trim colours. */
  colours: readonly [primary: string, accent: string] | null;
}

/**
 * The colours of a colourway. `home`, `away` and `third` are their fixed pair. `club` is the
 * academy's primary and accent from `theme`; it falls back to `home` when there is no theme (or
 * either colour is not hex), when the setting is off, or when the body is below 3:1 against the
 * trim or against `ground` (the avatar's background colour, when known).
 */
export function colourwayColours(
  colourway: AvatarColourway | null | undefined,
  theme?: AvatarClubTheme | null,
  ground?: string | null,
): AvatarKitColours {
  const home: AvatarKitColours = {
    colourway: "home",
    parts: AVATAR_COLOURWAYS.home,
    colours: null,
  };
  if (!colourway || colourway === "home") return home;
  if (colourway !== "club")
    return { colourway, parts: AVATAR_COLOURWAYS[colourway], colours: null };
  if (!theme || theme.enabled === false) return home;
  const { primary, accent } = theme;
  if (!isAvatarHex(primary) || !isAvatarHex(accent)) return home;
  if (hexContrast(primary, accent) < AVATAR_CLUB_MIN_CONTRAST) return home;
  if (isAvatarHex(ground) && hexContrast(primary, ground) < AVATAR_CLUB_MIN_CONTRAST) return home;
  return { colourway: "club", parts: ["club", "clubTrim"], colours: [primary, accent] };
}

/** The soft shadow the bust casts on the ground (`soft3d`). */
export const AVATAR_GROUND_SHADOW: AvatarSpec = E(200, 392, 170, 26, "shadow", SOFT);
