export { firstNameOnly } from "@academorix/domain";

/**
 * The letters of a tile that is not one person (a team, a branch, an academy): the ONE shared rule,
 * `@academorix/ui/names` (CTO, 27 Nov). A person never gets letters; they get `PersonAvatar`.
 */
export { initialsOf } from "@academorix/ui/names";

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
