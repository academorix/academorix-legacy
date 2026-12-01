export { firstNameOnly } from "@academorix/domain";

/**
 * The letters of a tile that is not one person (a team, a branch, an academy): the ONE shared rule
 * (CTO, 27 Nov). It lives here, in plain TypeScript with no UI import, so the backend can reach this
 * package; `@academorix/ui/names` re-exports it for the screens (direction: UI -> logic, never the
 * other way; the backend closure check enforces it). A person never gets letters; they get `PersonAvatar`.
 *
 * Up to two initials: the first letter of the first and the last word that have a letter (any
 * script: a letter is a letter), upper-cased. Never punctuation, so "Hassan, Rami" gives "HR", not
 * "H,". The Arabic article "ال" is never an initial: "عمر المري" gives "عم". A name with no letter
 * at all gives "?", so a tile never draws empty.
 */
export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w))
    .map((w) => {
      const bare = w.replace(/^[^\p{L}]+/u, "");
      return [...(/^ال\p{L}{2,}/u.test(bare) ? bare.slice(2) : bare)][0] ?? "";
    });
  const picked =
    letters.length > 1 ? [letters[0], letters[letters.length - 1]] : letters.slice(0, 1);
  return picked.join("").toLocaleUpperCase() || "?";
}

/** The first letter upper-cased and the rest left as it is ("own domain" → "Own domain"). */
export function capitalise(text: string): string {
  const [first = ""] = text;
  return first ? first.toUpperCase() + text.slice(first.length) : text;
}

/**
 * An id or key read as words, for the place an id has no word of its own yet:
 * `own_domain`, `ownDomain`, `pro-plus` → "Own domain", "Own domain", "Pro plus". Splits camelCase,
 * turns `_`, `-` and `.` into spaces, lower-cases the rest and capitalises the first letter. An id
 * with nothing to read comes back unchanged. English only: a screen shows this behind a catalog
 * key, never instead of one.
 */
export function humanId(id: string): string {
  const words = id
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return words ? capitalise(words) : id;
}
