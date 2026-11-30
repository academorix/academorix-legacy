/*
 * The model of a person's picture (owner J, 19 Nov; CTO, 27 Nov; ui.md "Avatars" and "J
 * PersonAvatar"). No React, no DOM, no library, so the web part (`@academorix/ui/web`
 * `PersonAvatar`) and the phone's (`apps/academorix/mobile/src/components/ui/person-avatar.tsx`) read the same
 * rules through `@academorix/ui/person`.
 *
 * A PERSON NEVER GETS INITIALS. What is drawn, first that applies:
 *   1. a photo the person consented to and chose (an athlete's consented photo, a staff member's
 *      approved official photo): the app hands it over, it is never built from a name or an id;
 *      a guardian has no photo;
 *   2. the cast character they picked (a library pick: the app's own picture of it, or its cast
 *      head when the cast ships it);
 *   3. a default cast character, the same one on every screen and every reload: picked from the
 *      cast by the person's PUBLIC id (`ath_…`, `usr_…`), never by a name, an email or a phone.
 * If the picture fails to load, the default cast head shows; if that fails too, the plain ground
 * (named by the person, with no letters). The lettered tile is for things that are not one person
 * (a team, a branch, an academy, a venue, a household): `initialsOf` in `./names`.
 */
export const PERSON_SIZES = { xs: 24, sm: 32, md: 40, lg: 56, xl: 80 } as const;
export type PersonSize = keyof typeof PERSON_SIZES;

export type PersonKind = "athlete" | "guardian" | "staff";

/** A cast id is the file stem: lowercase letters, digits and hyphens only (so it can never be a path). */
const CAST_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isCastId = (id: string): boolean => CAST_ID.test(id);

/**
 * The cast heads every app ships (webp; `apps/academorix/landing/public/cast`, `apps/academorix/console/public/cast`,
 * `apps/academorix/mobile/src/assets/cast`, kept byte-equal by the apps' tests). The default character of a person
 * is one of these. Append-only: never rename, reorder or remove one, or every default moves.
 */
export const CAST_IDS = [
  "char-hana",
  "char-idris",
  "char-layla",
  "char-lina",
  "char-maya",
  "char-musa",
  "char-noura",
  "char-zayd",
] as const;
export type CastId = (typeof CAST_IDS)[number];

const SHIPPED: ReadonlySet<string> = new Set(CAST_IDS);

/** Is this cast head shipped with the apps (so it needs no other source)? */
export const isShippedCast = (id: string): id is CastId => SHIPPED.has(id);

/**
 * The default cast character of a person: FNV-1a (32 bit) over their public id, onto `CAST_IDS`.
 * Deterministic, so the same person is the same character on every screen, in every app and after
 * every reload. Only ever a public id: a name would give two people with one name one face and
 * change the face when the name is corrected.
 */
export function defaultCastId(publicId: string): CastId {
  let h = 0x811c9dc5;
  for (let i = 0; i < publicId.length; i++) {
    h ^= publicId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return CAST_IDS[h % CAST_IDS.length] ?? "char-zayd";
}

/**
 * The address of a cast image (webp as shipped). `size` is the displayed width in px; one file
 * serves every step today, so it only picks the step the part draws at. Returns null for an id that
 * is not a cast id.
 */
export function castImageUrl(
  id: string,
  _size: PersonSize | number = "md",
  base = "/cast",
): string | null {
  if (!isCastId(id)) return null;
  return `${base.replace(/\/+$/, "")}/${id}.webp`;
}

/** A library pick's cast head, when the cast ships it: "omar" → null, "zayd" → "char-zayd". */
export function shippedCastOf(characterId: string | null | undefined): CastId | null {
  const id = characterId ? `char-${characterId}` : "";
  return isShippedCast(id) ? id : null;
}

export interface PersonPictureInput {
  kind: PersonKind;
  /** The person's public id (`ath_…`, `usr_…`): seeds the default character. Never a name. */
  publicId: string;
  /** A picked cast character's file stem (`char-zayd`). */
  castId?: string | null;
  /** A picked character's picture the app resolved itself (the brand pack's crop). */
  pictureUrl?: string | null;
  /** A photo the person consented to and chose: an athlete's or a staff member's, never a guardian's. */
  photoUrl?: string | null;
  /** Where the cast images are served from (default `/cast`). */
  base?: string;
}

export interface PersonPicture {
  /** The picture to draw first. */
  src: string;
  /** Whether `src` is the person's photo (the verified mark may show only on it). */
  isPhoto: boolean;
  /** The default cast head, when `src` is something else: drawn if `src` fails to load. */
  fallback: string | null;
}

/** What the part draws for a person: always a picture, never initials (see the header). */
export function avatarSource(p: PersonPictureInput): PersonPicture {
  const fallback = castImageUrl(defaultCastId(p.publicId), "md", p.base) ?? "";
  const picked = p.castId ? castImageUrl(p.castId, "md", p.base) : null;
  const photo = p.kind === "guardian" ? null : p.photoUrl || null;
  const src = photo ?? (p.pictureUrl || null) ?? picked ?? fallback;
  return { src, isPhoto: src === photo, fallback: src === fallback ? null : fallback };
}
