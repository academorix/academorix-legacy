/*
 * People without a portrait are drawn as one of the app's drawn characters, picked from a stable
 * id (a seed). The picking lives here, in one place, so the app and the demo's world agree: the
 * app never decides a face of its own and the world can spread the faces of one list (an
 * academy's staff, the officials) so two people beside each other do not share one.
 */

/**
 * The drawn characters the app ships, in a fixed order: the file of one is
 * `apps/oversight/oversight/public/people/drawn-<key>.svg`.
 */
export const DRAWN_CHARACTER_KEYS = [
  "bilal",
  "faisal",
  "hamada",
  "hamads",
  "huda",
  "karims",
  "latifa",
  "linay",
  "rashid",
  "samira",
  "tamer",
  "yaran",
] as const;

export type DrawnCharacterKey = (typeof DRAWN_CHARACTER_KEYS)[number];

/** How many drawn characters the app ships. */
export const DRAWN_CHARACTER_COUNT = DRAWN_CHARACTER_KEYS.length;

/** The index (0 to `DRAWN_CHARACTER_COUNT - 1`) of the character a seed is drawn as. */
export function characterIndex(seed: string): number {
  // FNV-1a, 32 bit: small, stable across runtimes and spreads short ids well.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % DRAWN_CHARACTER_COUNT;
}

/** The stable id of a named adult: the name as written in Latin letters, with an optional salt. */
export function personSeed(name: string, salt = 0): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return salt === 0 ? `per_${slug}` : `per_${slug}~${salt}`;
}
