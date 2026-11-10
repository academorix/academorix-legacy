/**
 * The default avatar set: what a person without a photo wears.
 *
 * One composition for everyone, on the role-avatar canvas (`ROLE_AVATAR_BOX`): a tinted ground,
 * the sport's surface lines tone-on-tone, one brand pictogram (or the caller's initials) and
 * the leaning slash. The art is brand pictograms and sport patterns only, never a likeness.
 *
 * - **Which art** comes from data: the person's role picks the figure (`ROLE_AVATARS`), and an
 *   athlete with a sport wears that sport's own pictogram over that sport's own surface
 *   (`sport(key).card`). No sport, or a sport the registry does not know, is the neutral grid.
 * - **Which tint** comes from a hash of a stable public id (`ath_…`, `usr_…`, a staff id), so the
 *   same person looks the same on every screen and device. A name, an email or anything else
 *   personal is never hashed: a seed that looks like one is refused and the person wears their
 *   role's tint instead.
 *
 * Tints are brand marks and stay the same in light and dark; the apps add the hairline `border`
 * token. `token` names the custom property in the brand `tokens.css` (web), `hex` is the same
 * colour resolved to sRGB for native and for the static set in `@academorix/brand`.
 */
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
  admin: "volt",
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

/** A pictogram name in `@academorix/brand/pictograms` (`PICTOGRAMS` / `UI_PICTOGRAMS`). */
export type AvatarPictogram = SportPictogram | "ui-home" | "coach" | "guardian" | "athlete";

export interface DefaultAvatarInput {
  /** Which figure: `avatarRoleFor(role | persona)`. */
  role: AvatarRole;
  /** A stable public id of the person. Never a name, an email or a phone number. */
  seed?: string | null;
  /** The person's sport, when the screen has one. Read from the sport registry. */
  sportKey?: string | null;
  /** Shown instead of the pictogram where the screen shows initials (two characters at most). */
  initials?: string | null;
}

export interface DefaultAvatar {
  role: AvatarRole;
  tint: AvatarTint;
  pictogram: AvatarPictogram;
  /** A key of `SPORT_PATTERNS` in `@academorix/brand/sport-patterns`. */
  pattern: SurfacePattern;
  /** Up to two characters, or null to draw the pictogram. */
  initials: string | null;
}

const NEUTRAL_PATTERN: SurfacePattern = "grid";

function knownSport(key: string | null | undefined): SportKey | null {
  return key != null && Object.hasOwn(SPORTS, key) ? (key as SportKey) : null;
}

/** Everything the apps need to draw one default avatar. Pure; reads nothing but its input. */
export function defaultAvatar(input: DefaultAvatarInput): DefaultAvatar {
  const key = knownSport(input.sportKey);
  const card = key ? sport(key).card : null;
  const initials = [...(input.initials ?? "").trim()].slice(0, 2).join("");
  return {
    role: input.role,
    tint: avatarTint(input.seed, input.role),
    pictogram:
      input.role === "athlete" && card ? card.pictogram : ROLE_AVATARS[input.role].pictogram,
    pattern: card ? card.pattern : NEUTRAL_PATTERN,
    initials: initials === "" ? null : initials,
  };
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
