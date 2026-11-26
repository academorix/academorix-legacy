/*
 * The model of a person's picture (owner J, 19 Nov; ui.md "Avatars"): sizes, the cast image address
 * and the initials of a chip. No React and no library, so the web part and any other surface read
 * the same rules.
 *
 *   athlete   the 3D head of the cast (`char-zayd`, `char-lib-07`), never a drawn avatar
 *   guardian  a neutral initials chip until adult heads exist
 *   staff     the approved official photo the app hands over (a signed URL); the initials chip until
 *             there is one
 */
export const PERSON_SIZES = { xs: 24, sm: 32, md: 40, lg: 56, xl: 80 } as const;
export type PersonSize = keyof typeof PERSON_SIZES;

export type PersonKind = "athlete" | "guardian" | "staff";

/** A cast id is the file stem: lowercase letters, digits and hyphens only (so it can never be a path). */
const CAST_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const isCastId = (id: string): boolean => CAST_ID.test(id);

/**
 * The address of a cast image (webp as shipped in `apps/web/public/cast`). `size` is the displayed width
 * in px; one file serves every step today, so it only picks the step the part draws at. Returns null
 * for an id that is not a cast id.
 */
export function castImageUrl(
  id: string,
  _size: PersonSize | number = "md",
  base = "/cast",
): string | null {
  if (!isCastId(id)) return null;
  return `${base.replace(/\/+$/, "")}/${id}.webp`;
}

/** Up to two initials, by letter (Arabic and other scripts work: a letter is a letter). The Arabic
 *  article "ال" is not an initial: "المري" gives م. */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w));
  const letters = words.map((w) => {
    const bare = w.replace(/^[^\p{L}]+/u, "");
    return [...(/^ال\p{L}{2,}/u.test(bare) ? bare.slice(2) : bare)][0] ?? "";
  });
  const picked =
    letters.length > 1 ? [letters[0], letters[letters.length - 1]] : letters.slice(0, 1);
  return picked.join("").toLocaleUpperCase();
}

/** What the part draws for a person: the picture it has, never a guess. */
export function avatarSource(p: {
  kind: PersonKind;
  castId?: string | null;
  photoUrl?: string | null;
  base?: string;
}): { type: "image"; src: string } | { type: "initials" } {
  if (p.kind === "athlete" && p.castId) {
    const src = castImageUrl(p.castId, "md", p.base);
    if (src) return { type: "image", src };
  }
  if (p.kind === "staff" && p.photoUrl) return { type: "image", src: p.photoUrl };
  return { type: "initials" };
}
