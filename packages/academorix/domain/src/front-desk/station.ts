/**
 * The check-in station's name lookup (review H3). The station is a family-facing screen, so its
 * search is deliberately narrow: you must already know a child's first name and the first letter
 * of their last name ("Sam K"). There is no prefix search, so typing a couple of letters can't
 * list the academy, and what comes back is a short label ("Sam K."), never a full name.
 */

/** Most matches the station shows for one search. */
export const STATION_LOOKUP_LIMIT = 5;

export interface StationQuery {
  /** The first name, folded (case and accents ignored). */
  first: string;
  /** The first letter of the last name, folded. */
  initial: string;
}

/** Case, accents and stray spaces never decide a match. */
const fold = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();

const firstLetter = (s: string) => [...fold(s)][0] ?? "";

/**
 * "Sam K" or "Sam K." → the first name and the last initial; anything else (one word, a whole
 * last name, a single-letter first name) → null, which finds nobody.
 */
export function parseStationQuery(q: string): StationQuery | null {
  const parts = q.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1]!.replace(/\.$/, "");
  const first = parts.slice(0, -1).join(" ");
  if ([...last].length !== 1 || !/^\p{L}$/u.test(last)) return null;
  if ([...first].length < 2 || !/^[\p{L}][\p{L}' ’.-]*$/u.test(first)) return null;
  return { first: fold(first), initial: fold(last) };
}

/** The person's first name is the query's, and their last name starts with its initial. */
export function matchesStationQuery(
  person: { firstName: string; lastName: string },
  query: StationQuery,
): boolean {
  return fold(person.firstName) === query.first && firstLetter(person.lastName) === query.initial;
}

/** "Sam K." — all the station ever shows of a child's name. */
export function stationLabel(person: { firstName: string; lastName: string }): string {
  const initial = [...person.lastName.trim()][0]?.toLocaleUpperCase();
  return initial ? `${person.firstName.trim()} ${initial}.` : person.firstName.trim();
}

/** `stationLabel` for a name held as one string ("Sam Khoury"): first word and the last word's initial. */
export function stationLabelOfFullName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return parts[0] ?? "";
  return stationLabel({ firstName: parts[0]!, lastName: parts[parts.length - 1]! });
}
