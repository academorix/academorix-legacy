/**
 * The default avatar set: what a person without a photo wears.
 *
 * A person is drawn as a **character** (`character`): a head-and-shoulders bust built from
 * parts (head, skin, hair or headwear, expression, the role's outfit or the sport's kit) in one
 * of two styles. The drawing lives in `@academorix/brand/avatars`; this file decides which
 * parts a person wears. A row that is not one person (a household) passes `initials` and gets
 * the lettered tile instead (tinted ground, sport surface lines, initials, the leaning slash).
 *
 * - **The outfit** comes from data, never from a choice: the role picks it (`avatarRoleFor`),
 *   and an athlete wears the kit of their sport (`sport(key).card.avatarKit`). No sport, or one
 *   the registry does not know, is the generic training top.
 * - **The parts** come from a hash of a stable public id, so the same person looks the same on
 *   every screen and device, until they choose their own (`avatar-config.ts`, stored as
 *   `avatar` on their profile). No part implies a gender or an age; a face is friendly and
 *   abstract, never a likeness of a person.
 * - A name, an email or anything else personal is never hashed: a seed that looks like one is
 *   refused and the person wears their role's parts instead.
 *
 * `tint` colours the initials tile only. `token` names the custom property in the brand
 * `tokens.css` (web), `hex` is the same colour resolved to sRGB for native and static files.
 */
import {
  AVATAR_BACKGROUNDS,
  AVATAR_DEFAULT_HAIRS,
  AVATAR_EDITABLE,
  AVATAR_HEADS,
  AVATAR_SKINS,
  avatarExtra,
  readAvatarConfig,
  storedAvatar,
  type AvatarCharacterId,
  type AvatarAudience,
  type AvatarBackground,
  type AvatarConfig,
  type AvatarExpression,
  type AvatarExtraGroup,
  type AvatarField,
  type AvatarHair,
  type AvatarHead,
  type AvatarKit,
  type AvatarRoleOutfit,
  type AvatarSkin,
  type AvatarCharacterStyle,
} from "./avatar-config";
import type { SportPictogram, SurfacePattern } from "./card-config";
import { ROLE_AVATARS, ROLE_AVATAR_BOX, type AvatarRole } from "./role-avatars";
import { SPORTS, sport, type SportKey } from "./sports";

export interface AvatarColor {
  /** CSS custom property in the brand `tokens.css`. */
  token: string;
  /** The same colour as sRGB hex. */
  hex: string;
}

const VOLT: AvatarColor = { token: "--volt", hex: "#B5FF56" };
const VOLT_100: AvatarColor = { token: "--volt-100", hex: "#EBFFD5" };
const VOLT_300: AvatarColor = { token: "--volt-300", hex: "#D5FFA7" };
const VOLT_700: AvatarColor = { token: "--volt-700", hex: "#3A7411" };
const VOLT_900: AvatarColor = { token: "--volt-900", hex: "#1B3F0B" };
const NIGHT: AvatarColor = { token: "--night", hex: "#090B08" };
const CHALK: AvatarColor = { token: "--chalk", hex: "#F5F5F4" };

export type AvatarTintKey = "grass" | "pine" | "volt" | "chalk" | "night" | "mint";

export interface AvatarTint {
  key: AvatarTintKey;
  /** Tile fill. */
  ground: AvatarColor;
  /** Pictogram stroke and initials. At least 4.5:1 on the ground. */
  ink: AvatarColor;
  /** The sport's surface lines: one step off the ground, never competing with the ink. */
  pattern: AvatarColor;
  /** The leaning slash. */
  slash: AvatarColor;
}

/** The whole palette. Order is part of the contract: the picker indexes into it. */
export const AVATAR_TINTS: readonly AvatarTint[] = [
  { key: "grass", ground: VOLT_700, ink: CHALK, pattern: VOLT_900, slash: VOLT },
  { key: "pine", ground: VOLT_900, ink: VOLT, pattern: VOLT_700, slash: VOLT },
  { key: "volt", ground: VOLT, ink: NIGHT, pattern: VOLT_300, slash: NIGHT },
  { key: "chalk", ground: CHALK, ink: VOLT_900, pattern: VOLT_300, slash: VOLT_700 },
  { key: "night", ground: NIGHT, ink: VOLT, pattern: VOLT_900, slash: VOLT },
  { key: "mint", ground: VOLT_100, ink: VOLT_900, pattern: VOLT_300, slash: VOLT_700 },
];

/** The tint a role wears when there is no usable seed (the ACA-503 role colours). */
export const ROLE_AVATAR_TINT: Readonly<Record<AvatarRole, AvatarTintKey>> = {
  owner: "volt",
  admin: "volt",
  medical: "chalk",
  coach: "chalk",
  guardian: "pine",
  athlete: "grass",
};

/**
 * A seed is usable only when it looks like an opaque id: 3 to 128 characters of letters, digits,
 * `_`, `-`, `:` or `.`, with at least one digit or separator. That refuses names ("Reem Al
 * Hashimi", "Reem"), emails and phone numbers written with a plus or spaces.
 */
export function isAvatarSeed(seed: string | null | undefined): seed is string {
  return (
    typeof seed === "string" && /^[A-Za-z0-9_\-:.]{3,128}$/.test(seed) && /[0-9_\-:.]/.test(seed)
  );
}

/** FNV-1a over the seed's UTF-16 units, then a murmur finaliser so near-equal ids spread. */
export function avatarHash(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function tintByKey(key: AvatarTintKey): AvatarTint {
  return AVATAR_TINTS.find((t) => t.key === key) ?? AVATAR_TINTS[0]!;
}

/** The tint for a person: hashed from a usable seed, else the role's own. */
export function avatarTint(seed: string | null | undefined, role: AvatarRole): AvatarTint {
  if (!isAvatarSeed(seed)) return tintByKey(ROLE_AVATAR_TINT[role]);
  return AVATAR_TINTS[avatarHash(seed) % AVATAR_TINTS.length]!;
}

// ── Characters ───────────────────────────────────────────────────────────────────────────────

export type AvatarHairTone = "black" | "espresso" | "brown" | "auburn" | "blonde" | "grey";
/** `club`: the academy's theme colours (the brand resolves it and falls back to home). */
export type AvatarColourway = "home" | "away" | "third" | "club";
export type AvatarBelt = "white" | "yellow" | "orange" | "green" | "blue" | "brown" | "black";
export type AvatarBeard = "full" | "stubble" | "moustache";
export type AvatarGlasses = "round" | "square";

/** Everything `@academorix/brand/avatars` needs to draw one character (same shape, tested). */
export interface AvatarCharacter {
  role: AvatarRole;
  style: AvatarCharacterStyle;
  head: AvatarHead;
  skin: AvatarSkin;
  hair: AvatarHair;
  /** The hair colour; unused by bald heads and headwear. */
  tone: AvatarHairTone;
  expression: AvatarExpression;
  background: AvatarBackground;
  /** The role's outfit, or an athlete's kit. Never chosen freely: it follows role and sport. */
  outfit: AvatarRoleOutfit | AvatarKit;
  /** An athlete's colourway; null for every other role. */
  colourway: AvatarColourway | null;
  /** The gi's belt; null unless the athlete wears one. */
  belt: AvatarBelt | null;
  /** Adult roles only. */
  beard: AvatarBeard | null;
  glasses: AvatarGlasses | null;
}

const TONES: readonly AvatarHairTone[] = ["black", "espresso", "brown", "auburn", "blonde", "grey"];

/** The audience of a role's avatar: athletes get the athlete parts, everyone else a member's. */
export function avatarAudience(role: AvatarRole): AvatarAudience {
  return role === "athlete" ? "athlete" : "member";
}

/** The parts a role wears when there is no usable seed and no choice. */
const ROLE_PARTS: Readonly<
  Record<AvatarRole, { head: AvatarHead; skin: AvatarSkin; hair: AvatarHair; tone: AvatarHairTone }>
> = {
  owner: { head: "taper", skin: "s4", hair: "side-part", tone: "brown" },
  admin: { head: "oval", skin: "s3", hair: "bun", tone: "black" },
  medical: { head: "round", skin: "s5", hair: "bob", tone: "espresso" },
  coach: { head: "square", skin: "s2", hair: "crop", tone: "black" },
  guardian: { head: "oval", skin: "s2", hair: "long-straight", tone: "brown" },
  athlete: { head: "round", skin: "s3", hair: "short", tone: "black" },
};

const ROLE_BACKGROUND: Readonly<Record<AvatarRole, AvatarBackground>> = {
  owner: "volt",
  admin: "sky",
  medical: "mint",
  coach: "volt",
  guardian: "sand",
  athlete: "volt",
};

function knownSport(key: string | null | undefined): SportKey | null {
  return key != null && Object.hasOwn(SPORTS, key) ? (key as SportKey) : null;
}

/** A sport's kit, read from its card config; no sport (or an unknown one) is the training top. */
export function avatarKitFor(sportKey: string | null | undefined): AvatarKit {
  const key = knownSport(sportKey);
  return key ? sport(key).card.avatarKit : "training";
}

/**
 * The parts picked from a person's stable id. Each part has its own salt, so changing one list
 * never moves another part. An athlete is never given grey hair; nobody is given a head
 * covering, a shaved head or sports headwear (`AVATAR_DEFAULT_HAIRS`): those are only chosen.
 */
function seededParts(seed: string, role: AvatarRole) {
  const pick = <T>(salt: string, list: readonly T[]): T =>
    list[avatarHash(`${salt}:${seed}`) % list.length]!;
  return {
    head: pick("head", AVATAR_HEADS),
    skin: pick("skin", AVATAR_SKINS),
    hair: pick("hair", AVATAR_DEFAULT_HAIRS),
    tone: pick("tone", role === "athlete" ? TONES.slice(0, 5) : TONES),
    // Mostly smiles: a grin or a calm face one time in four each.
    expression: pick<AvatarExpression>("face", ["smile", "smile", "grin", "calm"]),
    background: pick("ground", AVATAR_BACKGROUNDS),
  };
}

/** A pictogram name in `@academorix/brand/pictograms` (`PICTOGRAMS` / `UI_PICTOGRAMS`). */
export type AvatarPictogram = SportPictogram | "ui-home" | "coach" | "guardian" | "athlete";

export interface DefaultAvatarInput {
  /** Which figure: `avatarRoleFor(role | persona)`. */
  role: AvatarRole;
  /** A stable public id of the person. Never a name, an email or a phone number. */
  seed?: string | null;
  /** The person's sport, when the screen has one. Read from the sport registry. */
  sportKey?: string | null;
  /** Shown instead of the character where the row is not one person (two characters at most). */
  initials?: string | null;
  /**
   * What the person chose: the `avatar` object of their profile (`AvatarConfigWire`). Read
   * leniently: anything off the allow-lists, or not allowed for this role, is ignored.
   */
  avatar?: unknown;
  /** A face id of the first avatar set, for a profile that still holds one. */
  choice?: unknown;
}

export interface DefaultAvatar {
  role: AvatarRole;
  tint: AvatarTint;
  /** The character to draw (`@academorix/brand/avatars`) unless `initials` is set. */
  character: AvatarCharacter;
  /** True when the person switched seasonal themes off for themself. */
  seasonOff: boolean;
  /** True when the person hides their earned badge. */
  badgeOff: boolean;
  /** The role's or sport's pictogram. Kept for surfaces that still draw a glyph. */
  pictogram: AvatarPictogram;
  /** A key of `SPORT_PATTERNS` in `@academorix/brand/sport-patterns`. */
  pattern: SurfacePattern;
  /** Up to two characters, or null to draw the character. */
  initials: string | null;
}

const NEUTRAL_PATTERN: SurfacePattern = "grid";

/**
 * The character a person wears: their own choices where they made them and may make them, the
 * parts picked from their id for the rest, the role's parts when there is no usable id. The
 * outfit is never a choice: a member wears their role's, an athlete their sport's kit (or the
 * generic top they picked). Pure; reads nothing but its input.
 */
export function avatarCharacter(input: DefaultAvatarInput): AvatarCharacter {
  const { role } = input;
  const allowed = AVATAR_EDITABLE[avatarAudience(role)];
  const chosen = storedAvatar(input.avatar, input.choice);
  const field = <F extends AvatarField>(f: F): AvatarConfig[F] | undefined =>
    allowed.fields.includes(f) ? chosen?.[f] : undefined;
  const extra = (g: AvatarExtraGroup): string | null =>
    allowed.extras.includes(g) ? avatarExtra(chosen, g) : null;
  const base = isAvatarSeed(input.seed)
    ? seededParts(input.seed, role)
    : { ...ROLE_PARTS[role], expression: "smile" as const, background: ROLE_BACKGROUND[role] };
  const athlete = role === "athlete";
  const wear = extra("wear");
  const outfit: AvatarCharacter["outfit"] = !athlete
    ? role
    : wear === "training" || wear === "fitness"
      ? wear
      : avatarKitFor(input.sportKey);
  return {
    role,
    style: field("style") ?? "soft3d",
    head: field("head") ?? base.head,
    skin: field("skin") ?? base.skin,
    hair: field("hair") ?? base.hair,
    tone: (extra("tone") as AvatarHairTone | null) ?? base.tone,
    expression: field("expression") ?? base.expression,
    background: field("background") ?? base.background,
    outfit,
    colourway: athlete ? ((extra("kit") as AvatarColourway | null) ?? "home") : null,
    belt: outfit === "martial-arts" ? ((extra("belt") as AvatarBelt | null) ?? "white") : null,
    beard: extra("beard") as AvatarBeard | null,
    glasses: extra("glasses") as AvatarGlasses | null,
  };
}

/** Everything the apps need to draw one default avatar. Pure; reads nothing but its input. */
export function defaultAvatar(input: DefaultAvatarInput): DefaultAvatar {
  const key = knownSport(input.sportKey);
  const card = key ? sport(key).card : null;
  const initials = [...(input.initials ?? "").trim()].slice(0, 2).join("");
  const chosen = storedAvatar(input.avatar, input.choice);
  return {
    role: input.role,
    tint: avatarTint(input.seed, input.role),
    character: avatarCharacter(input),
    seasonOff: avatarExtra(chosen, "season") === "off",
    badgeOff: avatarExtra(chosen, "badge") === "off",
    pictogram:
      input.role === "athlete" && card ? card.pictogram : ROLE_AVATARS[input.role].pictogram,
    pattern: card ? card.pattern : NEUTRAL_PATTERN,
    initials: initials === "" ? null : initials,
  };
}

/**
 * What an athlete's face is (AC-8, owner 15 Nov, ruled again 20 Nov): the athlete shows their initials on the kit
 * tile. The athlete avatar builder is removed, so a stored builder config or a face id of the first avatar set is
 * IGNORED (kept in the database, never deleted, never drawn); no character is chosen for a child from their id. A
 * character library pick (AC-1, `avatar.character`) is the only thing that turns initials into a character: it answers
 * `library` with the pick's id, which the apps draw from `@academorix/brand/characters` (AC-3). Every other role keeps its character. Pure; reads nothing but its input. `avatarCharacter`
 * itself is unchanged (the other roles' builders and previews still need a full character).
 */
export type AthleteFace =
  | { kind: "initials" }
  | { kind: "character"; character: AvatarCharacter }
  /** A ready-made character from the library (AC-1), drawn from its image pack (AC-3). */
  | { kind: "library"; id: AvatarCharacterId };

export function athleteFace(input: DefaultAvatarInput): AthleteFace {
  if (input.role === "athlete") {
    // Only the profile's own `avatar` object can name a library pick; a first-set face id never does.
    const id = readAvatarConfig(input.avatar)?.character;
    return id ? { kind: "library", id } : { kind: "initials" };
  }
  return { kind: "character", character: avatarCharacter(input) };
}

export type AvatarShape = "squircle" | "circle";

/**
 * Geometry on the 132 canvas. The squircle keeps the role-avatar layout; the circle pulls the
 * pictogram and the slash inside the inscribed circle so the mask never cuts them.
 */
export const DEFAULT_AVATAR_GEOMETRY: Readonly<
  Record<
    AvatarShape,
    {
      /** Pictogram placement: the 24 grid at `scale`, from (`x`, `y`). */
      glyph: { x: number; y: number; scale: number };
      /** Slash polygon, start-side point first; mirror with `defaultAvatarSlash`. */
      slash: readonly (readonly [number, number])[];
      /** Initials: centre and cap size in canvas units. */
      initials: { x: number; y: number; size: number };
    }
  >
> = {
  squircle: {
    glyph: { x: 30, y: 30, scale: 3 },
    slash: [
      [100, 122],
      [110, 122],
      [116, 92],
      [106, 92],
    ],
    initials: { x: 66, y: 66, size: 56 },
  },
  circle: {
    glyph: { x: 36, y: 34, scale: 2.5 },
    slash: [
      [88, 112],
      [97, 112],
      [102, 86],
      [93, 86],
    ],
    initials: { x: 66, y: 66, size: 46 },
  },
};

/** The slash for a shape; `mirror` flips it across the box for RTL. */
export function defaultAvatarSlash(shape: AvatarShape, mirror: boolean): string {
  return DEFAULT_AVATAR_GEOMETRY[shape].slash
    .map(([x, y]) => `${mirror ? ROLE_AVATAR_BOX - x : x},${y}`)
    .join(" ");
}

/**
 * The sport pattern sits on a 480 × 240 canvas; the avatar shows its start-side end (the first
 * 240 units: a goal area, lane ends, a baseline) scaled to the box. `strokeWidth` is in pattern
 * units, so the lines thin out with the avatar instead of turning to noise at 24 px; `opacity`
 * (on top of a layer's own) keeps them behind the pictogram.
 */
export const DEFAULT_AVATAR_PATTERN = {
  scale: ROLE_AVATAR_BOX / 240,
  strokeWidth: 3.5,
  opacity: 0.6,
} as const;
