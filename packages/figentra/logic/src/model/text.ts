export { firstNameOnly } from "@academorix/domain";

/** Words a person's name may start with that are not part of it ("Dr Layla Haddad"). */
const TITLE = /^(?:dr|mr|mrs|ms|prof)\.?$/i;

export interface InitialsOptions {
  /** How many letters at most (default 2). */
  max?: 1 | 2 | 3;
  /**
   * `first`: the first letters of the first words ("Layla Al Mansoori" → "LA").
   * `edges`: the first word and the last word ("Layla Al Mansoori" → "LM"); a single word gives
   * one letter.
   */
  mode?: "first" | "edges";
  /** Leave out a leading title such as "Dr" or "Prof" (default false). */
  skipTitles?: boolean;
}

/**
 * The letters of a name for an avatar tile, upper-cased. Splits on any white space, ignores empty
 * words, and takes whole characters rather than UTF-16 halves (so an emoji or a letter outside the
 * basic plane is never cut in two). An empty name gives an empty string.
 */
export function initialsOf(name: string, options: InitialsOptions = {}): string {
  const { max = 2, mode = "first", skipTitles = false } = options;
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0 && !(skipTitles && TITLE.test(word)));
  const letter = (word: string | undefined) => (word ? ([...word][0] ?? "") : "");
  const picked =
    mode === "edges"
      ? [words[0], words.length > 1 ? words[words.length - 1] : undefined]
      : words.slice(0, max);
  return picked.slice(0, max).map(letter).join("").toUpperCase();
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
