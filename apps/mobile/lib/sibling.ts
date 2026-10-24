/*
 * Sibling view (spec 057 G11): one schedule across a guardian's children, each child marked by
 * a colour plus their initial. The colour is picked from the child's id, so it is the same on
 * every card and every launch; the initial and the name beside it carry the meaning (colour is
 * never the only signal).
 */

/** Child markers: tokens from global.css, each with white text at AA contrast. */
export const SIBLING_COLOURS = [
  "bg-programme-aquatic",
  "bg-programme-youth",
  "bg-programme-academic",
  "bg-programme-combat",
  "bg-programme-team",
] as const;

/** The marker colour of one child (stable per athlete id). */
export function siblingColour(athleteId: string): (typeof SIBLING_COLOURS)[number] {
  let h = 0;
  for (let i = 0; i < athleteId.length; i++) h = (h * 31 + athleteId.charCodeAt(i)) >>> 0;
  return SIBLING_COLOURS[h % SIBLING_COLOURS.length]!;
}

/** The marker's letter: the first letter of the first name (any script), upper-cased. */
export const siblingInitial = (firstName: string) =>
  ([...firstName.trim()][0] ?? "?").toLocaleUpperCase();
