/**
 * The Academorix character avatars (owner decision, 2026-11-11; rule in `docs/standards/ui.md`,
 * "Avatars"). This file is the only drawing source: the console draws it inline, the mobile app
 * draws it with react-native-svg, and `avatars.css`, `assets/avatars/*.svg` and
 * `docs/generated/avatars.html` are generated from it (README, "Avatars").
 *
 * Grammar (the illustration set's language, as a head-and-shoulders bust):
 *  1. Solid filled shapes, no outlines. The only stroke is one thick cord (whistle, lanyard).
 *  2. A character is built from parts: a head shape, hair or headwear, a flat skin tone and the
 *     role's outfit. A *face* is one fixed combination of the first three (`AVATAR_FACES`); every
 *     role wears every face, so variety is cheap and no role implies a gender or an age.
 *  3. Faces are abstract: two dots for eyes, nothing else. Never a likeness of a person.
 *  4. Colours come only from the avatar tokens (`--avatar-*`). They are brand marks and stay the
 *     same in light and dark, like the logo; the apps add the hairline `border` token.
 *  5. Readable at 32 px inside a circle: 132 canvas, bust centred, shoulders cut by the mask.
 *
 * Which face a person wears and which ids exist is decided in `@academorix/domain`
 * (`defaultAvatar()`, `avatarChoices()`); this file only draws what it is given.
 */

/** Canvas and rounded-square radius; the same numbers as `ROLE_AVATAR_BOX` / `_RADIUS`. */
export const AVATAR_BOX = 132;
export const AVATAR_RADIUS = 36;

/** The bust is drawn on the 132 grid, then enlarged about the bottom centre to fill the mask. */
export const AVATAR_BUST_TRANSFORM = "matrix(1.08 0 0 1.08 -5.28 -10.56)";

export type AvatarCharacterRole = "owner" | "admin" | "medical" | "coach" | "guardian" | "athlete";

export const AVATAR_CHARACTER_ROLES: readonly AvatarCharacterRole[] = [
  "coach",
  "athlete",
  "guardian",
  "admin",
  "medical",
  "owner",
];

/** What an athlete wears, read from the sport's card layout by the domain. Never a sport key. */
export type AvatarKit = "plain" | "jersey" | "vest" | "polo" | "gi";

export const AVATAR_KITS: readonly AvatarKit[] = ["plain", "jersey", "vest", "polo", "gi"];

export type AvatarGround = "grass" | "pine" | "volt" | "chalk" | "night" | "mint";
export type AvatarSkin = 1 | 2 | 3 | 4 | 5;
export type AvatarHairTone = 1 | 2 | 3;

export type AvatarToken =
  | `ground-${AvatarGround}`
  | `skin-${AvatarSkin}`
  | `hair-${AvatarHairTone}`
  | "garment"
  | "trim"
  | "accent"
  | "light"
  | "feature";

/**
 * The avatar tokens. `css` is what `avatars.css` declares (`--avatar-<token>`, a brand variable
 * where one exists); `value` is the same colour resolved, for surfaces without CSS variables
 * (react-native-svg, the static SVG files, email). One set for light and dark.
 *
 * Grounds are pale (the six stable per-person tints), so every skin tone, hair tone and the dark
 * garment read on all of them; the contrast floor is tested in `avatar-set.test.ts`.
 */
export const AVATAR_TOKENS = {
  "ground-mint": { css: "var(--volt-100)", value: "#ebffd5" },
  "ground-grass": { css: "var(--volt-300)", value: "#d5ffa7" },
  "ground-volt": { css: "var(--volt)", value: "#b5ff56" },
  "ground-chalk": { css: "var(--chalk)", value: "#f5f5f4" },
  "ground-pine": { css: "oklch(0.94 0.075 150)", value: "#c8fad1" },
  "ground-night": { css: "oklch(0.93 0.05 110)", value: "#e9ebc5" },
  "skin-1": { css: "#e8b48a", value: "#e8b48a" },
  "skin-2": { css: "#d39b6c", value: "#d39b6c" },
  "skin-3": { css: "#b97c4f", value: "#b97c4f" },
  "skin-4": { css: "#94603a", value: "#94603a" },
  "skin-5": { css: "#7a4d2d", value: "#7a4d2d" },
  "hair-1": { css: "var(--ink)", value: "#080906" },
  "hair-2": { css: "#5b3b22", value: "#5b3b22" },
  "hair-3": { css: "#a9aaa4", value: "#a9aaa4" },
  garment: { css: "var(--volt-900)", value: "#1b3f0b" },
  trim: { css: "var(--volt-700)", value: "#3a7411" },
  accent: { css: "var(--volt)", value: "#b5ff56" },
  light: { css: "var(--chalk)", value: "#f5f5f4" },
  feature: { css: "var(--ink)", value: "#080906" },
} as const satisfies Record<AvatarToken, { css: string; value: string }>;

export const AVATAR_TOKEN_NAMES = Object.keys(AVATAR_TOKENS) as AvatarToken[];

/** A token's colour as the CSS variable the page resolves (console, site, any web surface). */
export function avatarVar(token: AvatarToken): string {
  return `var(--avatar-${token})`;
}

/** A token's colour resolved (react-native-svg, static files, email). */
export function avatarColour(token: AvatarToken): string {
  return AVATAR_TOKENS[token].value;
}

export type AvatarShapeTag = "path" | "rect" | "circle" | "ellipse" | "polyline";

export interface AvatarShape {
  tag: AvatarShapeTag;
  token: AvatarToken;
  /** A thick cord of this width (fill none, round joins and caps); absent = a filled form. */
  cord?: number;
  /** Even-odd fill: the shape has a hole (the face opening of a head covering). */
  evenodd?: boolean;
  /** Geometry only (`d`, `x`, `points` …): the same names in SVG, React and React Native. */
  attrs: Readonly<Record<string, string | number>>;
}

/** A part before its colours are known: `skin` and `hair` resolve to the face's own tones. */
type Tone = "skin" | "hair" | "garment" | "trim" | "accent" | "light" | "feature";
interface Part {
  tag: AvatarShapeTag;
  tone: Tone;
  cord?: number;
  evenodd?: boolean;
  attrs: Readonly<Record<string, string | number>>;
}

const path = (d: string, tone: Tone, evenodd = false): Part =>
  evenodd ? { tag: "path", tone, evenodd, attrs: { d } } : { tag: "path", tone, attrs: { d } };
const disc = (cx: number, cy: number, r: number, tone: Tone): Part => ({
  tag: "circle",
  tone,
  attrs: { cx, cy, r },
});
const rect = (x: number, y: number, width: number, height: number, tone: Tone, rx = 0): Part => ({
  tag: "rect",
  tone,
  attrs: rx ? { x, y, width, height, rx } : { x, y, width, height },
});
const cord = (points: string, tone: Tone): Part => ({
  tag: "polyline",
  tone,
  cord: 5,
  attrs: { points },
});

// ── Heads ────────────────────────────────────────────────────────────────────────────────────

export type AvatarHead = "round" | "oval" | "square" | "taper";

const HEADS: Readonly<Record<AvatarHead, Part>> = {
  round: disc(66, 58, 27, "skin"),
  oval: { tag: "ellipse", tone: "skin", attrs: { cx: 66, cy: 58, rx: 24, ry: 29 } },
  square: rect(40, 31, 52, 54, "skin", 19),
  taper: path(
    "M40 50C40 37 51 29 66 29C81 29 92 37 92 50V60C92 76 80 87 66 87C52 87 40 76 40 60Z",
    "skin",
  ),
};

const NECK = rect(55, 76, 22, 28, "skin");
const EYES: readonly Part[] = [disc(56, 62, 3.4, "feature"), disc(76, 62, 3.4, "feature")];

// ── Hair and headwear ────────────────────────────────────────────────────────────────────────

export type AvatarHair =
  | "short"
  | "crop"
  | "side"
  | "long"
  | "bob"
  | "bun"
  | "ponytail"
  | "curly"
  | "bald"
  | "cap"
  | "hijab";

const FRINGE = "M36 56C34 34 48 22 66 22C84 22 98 34 96 56C92 46 82 41 66 41C50 41 40 46 36 56Z";

/** `back` is painted behind the neck and head, `front` over them. Headwear is garment-coloured. */
const HAIR: Readonly<Record<AvatarHair, { back: readonly Part[]; front: readonly Part[] }>> = {
  short: { back: [], front: [path(FRINGE, "hair")] },
  crop: {
    back: [],
    front: [
      path(
        "M38 50V38C38 28 50 21 66 21C82 21 94 28 94 38V50C86 43 78 40 66 40C54 40 46 43 38 50Z",
        "hair",
      ),
    ],
  },
  side: {
    back: [],
    front: [
      path(
        "M36 58C33 35 48 22 68 22C86 22 98 35 96 58C94 50 90 45 84 42C72 51 54 51 41 46C38 50 36 54 36 58Z",
        "hair",
      ),
    ],
  },
  long: {
    back: [
      path(
        "M32 100V54C32 33 47 21 66 21C85 21 100 33 100 54V100C100 106 96 110 90 110H42C36 110 32 106 32 100Z",
        "hair",
      ),
    ],
    front: [path(FRINGE, "hair")],
  },
  bob: {
    back: [
      path(
        "M31 78V52C31 33 46 21 66 21C86 21 101 33 101 52V78C101 84 97 88 91 88H41C35 88 31 84 31 78Z",
        "hair",
      ),
    ],
    front: [path("M38 50V44C38 31 50 22 66 22C82 22 94 31 94 44V50Z", "hair")],
  },
  bun: { back: [disc(66, 19, 11, "hair")], front: [path(FRINGE, "hair")] },
  ponytail: {
    back: [path("M90 38C104 40 111 55 109 74C108 85 103 93 96 97C98 85 96 70 88 60Z", "hair")],
    front: [path(FRINGE, "hair")],
  },
  curly: {
    back: [
      disc(40, 52, 13, "hair"),
      disc(45, 36, 14, "hair"),
      disc(58, 26, 14, "hair"),
      disc(74, 26, 14, "hair"),
      disc(87, 36, 14, "hair"),
      disc(92, 52, 13, "hair"),
    ],
    front: [
      path(
        "M40 50C42 38 52 32 66 32C80 32 90 38 92 50C86 43 78 40 66 40C54 40 46 43 40 50Z",
        "hair",
      ),
    ],
  },
  bald: { back: [], front: [] },
  cap: {
    back: [],
    front: [
      path("M37 50C37 32 49 21 66 21C83 21 95 32 95 50Z", "garment"),
      path("M60 42H102C108 42 112 46 112 52H60Z", "garment"),
    ],
  },
  hijab: {
    back: [],
    front: [
      path(
        "M66 18C42 18 30 36 30 60C30 80 26 96 22 112H110C106 96 102 80 102 60C102 36 90 18 66 18Z" +
          "M66 37C77 37 85 47 85 60C85 73 77 83 66 83C55 83 47 73 47 60C47 47 55 37 66 37Z",
        "garment",
        true,
      ),
    ],
  },
};

export const AVATAR_HAIR_NAMES = Object.keys(HAIR) as AvatarHair[];
export const AVATAR_HEAD_NAMES = Object.keys(HEADS) as AvatarHead[];

// ── Faces ────────────────────────────────────────────────────────────────────────────────────

export interface AvatarFace {
  head: AvatarHead;
  hair: AvatarHair;
  skin: AvatarSkin;
  /** The hair tone; unused by bald heads and headwear. */
  hairTone: AvatarHairTone;
}

/**
 * The faces, by the ids the domain hands out (`AVATAR_FACE_IDS`). Order and content are part of
 * the contract: a stored choice and a person's default both name one of these. Add at the end.
 */
export const AVATAR_FACES = {
  f01: { head: "round", hair: "short", skin: 2, hairTone: 1 },
  f02: { head: "oval", hair: "long", skin: 1, hairTone: 2 },
  f03: { head: "square", hair: "crop", skin: 4, hairTone: 1 },
  f04: { head: "taper", hair: "hijab", skin: 3, hairTone: 1 },
  f05: { head: "round", hair: "curly", skin: 5, hairTone: 1 },
  f06: { head: "oval", hair: "bun", skin: 3, hairTone: 1 },
  f07: { head: "square", hair: "bald", skin: 2, hairTone: 1 },
  f08: { head: "taper", hair: "cap", skin: 1, hairTone: 1 },
  f09: { head: "round", hair: "bob", skin: 4, hairTone: 3 },
  f10: { head: "oval", hair: "ponytail", skin: 2, hairTone: 2 },
  f11: { head: "square", hair: "side", skin: 5, hairTone: 3 },
  f12: { head: "oval", hair: "hijab", skin: 1, hairTone: 1 },
  f13: { head: "round", hair: "cap", skin: 4, hairTone: 1 },
  f14: { head: "taper", hair: "side", skin: 3, hairTone: 2 },
  f15: { head: "oval", hair: "bald", skin: 5, hairTone: 1 },
  f16: { head: "square", hair: "long", skin: 3, hairTone: 1 },
} as const satisfies Record<string, AvatarFace>;

export type AvatarFaceId = keyof typeof AVATAR_FACES;

export const AVATAR_FACE_NAMES = Object.keys(AVATAR_FACES) as AvatarFaceId[];

// ── Outfits ──────────────────────────────────────────────────────────────────────────────────

/** Adult shoulders, and the narrower ones an athlete (a child) has. */
const SHOULDERS = "M8 132V124C8 108 22 99 44 97H88C110 99 124 108 124 124V132Z";
const SHOULDERS_YOUNG = "M18 132V126C18 111 30 102 46 100H86C102 102 114 111 114 126V132Z";

const NECK_CORD = cord("50,99 66,116 82,99", "accent");

/** Each role's outfit: `base` under the neck, `over` on top of everything (the role's mark). */
const OUTFITS: Readonly<
  Record<Exclude<AvatarCharacterRole, "athlete">, { base: readonly Part[]; over: readonly Part[] }>
> = {
  // A whistle on a cord.
  coach: {
    base: [path(SHOULDERS, "garment")],
    over: [NECK_CORD, disc(64, 121, 8, "accent"), rect(64, 113, 20, 8, "accent", 2)],
  },
  // A plain shirt collar.
  guardian: {
    base: [path(SHOULDERS, "garment")],
    over: [path("M42 97H62L55 116Z", "light"), path("M90 97H70L77 116Z", "light")],
  },
  // A lanyard with its card.
  admin: {
    base: [path(SHOULDERS, "garment")],
    over: [NECK_CORD, rect(55, 111, 22, 20, "accent", 3), rect(60, 116, 12, 5, "garment", 1)],
  },
  // A V-neck tunic with a cross.
  medical: {
    base: [path(SHOULDERS, "garment"), path("M54 97H78L66 114Z", "skin")],
    over: [rect(78, 103, 7, 22, "accent"), rect(70.5, 110.5, 22, 7, "accent")],
  },
  // A jacket over a shirt, with a crest pin.
  owner: {
    base: [path(SHOULDERS, "garment"), path("M52 97H80L66 124Z", "light")],
    over: [path("M78 101H94V110C94 116 90 119 86 121C82 119 78 116 78 110Z", "accent")],
  },
};

/** An athlete's top by kit. All on the narrower shoulders. */
const KITS: Readonly<Record<AvatarKit, { base: readonly Part[]; over: readonly Part[] }>> = {
  plain: {
    base: [path(SHOULDERS_YOUNG, "garment")],
    over: [path("M51 100H59L66 109L73 100H81L66 119Z", "accent")],
  },
  // Team shirt: V collar and shoulder stripes.
  jersey: {
    base: [path(SHOULDERS_YOUNG, "garment")],
    over: [
      path("M51 100H59L66 109L73 100H81L66 119Z", "accent"),
      path("M34 104L42 101L48 132H38Z", "accent"),
      path("M98 104L90 101L84 132H94Z", "accent"),
    ],
  },
  // Sleeveless: bare shoulders, scooped neck, a band across the chest.
  vest: {
    base: [
      path(SHOULDERS_YOUNG, "skin"),
      path(
        "M38 132V110C38 104 42 100 48 100H52C54 108 59 113 66 113C73 113 78 108 80 100H84C90 100 94 104 94 110V132Z",
        "garment",
      ),
    ],
    over: [rect(38, 120, 56, 7, "accent")],
  },
  // Collared shirt with a placket.
  polo: {
    base: [path(SHOULDERS_YOUNG, "garment")],
    over: [
      path("M44 100H62L56 116Z", "accent"),
      path("M88 100H70L76 116Z", "accent"),
      rect(63, 104, 6, 14, "accent"),
    ],
  },
  // Crossed lapels.
  gi: {
    base: [path(SHOULDERS_YOUNG, "garment")],
    over: [path("M74 100H85L62 132H49Z", "light"), path("M47 100H58L70 117L64 126Z", "light")],
  },
};

export interface AvatarCharacter {
  role: AvatarCharacterRole;
  face: AvatarFaceId;
  /** An athlete's top; ignored for every other role. */
  kit?: AvatarKit | null;
}

function resolve(part: Part, face: AvatarFace): AvatarShape {
  const token: AvatarToken =
    part.tone === "skin"
      ? `skin-${face.skin}`
      : part.tone === "hair"
        ? `hair-${face.hairTone}`
        : part.tone;
  const { tone: _tone, ...rest } = part;
  return { ...rest, token };
}

/**
 * Every shape of one character in paint order, without the ground: outfit, hair behind, neck,
 * head, eyes, hair or headwear in front, then the role's mark.
 */
export function avatarCharacterShapes(c: AvatarCharacter): readonly AvatarShape[] {
  const face: AvatarFace = AVATAR_FACES[c.face];
  const outfit = c.role === "athlete" ? KITS[c.kit ?? "plain"] : OUTFITS[c.role];
  const hair = HAIR[face.hair];
  return [
    ...outfit.base,
    ...hair.back,
    NECK,
    HEADS[face.head],
    ...EYES,
    ...hair.front,
    ...outfit.over,
  ].map((p) => resolve(p, face));
}

function shapeMarkup(s: AvatarShape): string {
  const geometry = Object.entries(s.attrs)
    .map(([k, v]) => `${k}="${v}"`)
    .join(" ");
  const colour = avatarColour(s.token);
  const paint = s.cord
    ? `fill="none" stroke="${colour}" stroke-width="${s.cord}" stroke-linejoin="round" stroke-linecap="round"`
    : `fill="${colour}"${s.evenodd ? ` fill-rule="evenodd"` : ""}`;
  return `<${s.tag} ${geometry} ${paint}/>`;
}

export type AvatarMask = "squircle" | "circle";

/** The ground and the bust of one character, unmasked: the inside of an `<svg>` or `<symbol>`. */
export function avatarCharacterMarkup(c: AvatarCharacter, ground: AvatarGround): string {
  const B = AVATAR_BOX;
  return [
    `<rect width="${B}" height="${B}" fill="${avatarColour(`ground-${ground}`)}"/>`,
    `<g transform="${AVATAR_BUST_TRANSFORM}">${avatarCharacterShapes(c).map(shapeMarkup).join("")}</g>`,
  ].join("");
}

/**
 * One character as standalone SVG markup with resolved colours (react-native-svg's `SvgXml`,
 * the static files, the contact sheet, email). `ground` is the person's tint; `border` draws
 * the hairline in the given colour; `label` names it, otherwise it is `aria-hidden`.
 */
export function avatarCharacterSvg(
  c: AvatarCharacter,
  o: {
    ground: AvatarGround;
    mask?: AvatarMask;
    /** Scopes the clip path where several avatars share one document. */
    id?: string;
    size?: number;
    border?: string;
    label?: string;
  },
): string {
  const B = AVATAR_BOX;
  const mask = o.mask ?? "squircle";
  const id = o.id ?? "avatar-mask";
  const size = o.size ? ` width="${o.size}" height="${o.size}"` : "";
  const a11y = o.label ? ` role="img" aria-label="${o.label}"` : ` aria-hidden="true"`;
  const clip =
    mask === "circle"
      ? `<circle cx="${B / 2}" cy="${B / 2}" r="${B / 2}"/>`
      : `<rect width="${B}" height="${B}" rx="${AVATAR_RADIUS}"/>`;
  const ring = !o.border
    ? ""
    : mask === "circle"
      ? `<circle cx="${B / 2}" cy="${B / 2}" r="${B / 2 - 1}" fill="none" stroke="${o.border}" stroke-width="2"/>`
      : `<rect x="1" y="1" width="${B - 2}" height="${B - 2}" rx="${AVATAR_RADIUS}" fill="none" stroke="${o.border}" stroke-width="2"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${B}"${size}${a11y}>`,
    `<clipPath id="${id}">${clip}</clipPath>`,
    `<g clip-path="url(#${id})">`,
    avatarCharacterMarkup(c, o.ground),
    `</g>`,
    ring,
    `</svg>`,
  ].join("");
}
