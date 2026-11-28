/*
 * "My realms" (AuthRealmStates E): the wire of one place the person holds, and their order. Pure,
 * so the order is tested on its own (my-realms-rule.test.ts); my-realms.ts reads the places.
 */

export type MyRealmKind = "academy" | "organization" | "authority";

export interface MyRealmWire {
  kind: MyRealmKind;
  /** `ten_…`, `acc_…` or `aut_…`. */
  id: string;
  /** The place's public name (an authority's in English, else its short name). */
  name: string;
  /** An authority's name in its languages (the console picks the reader's); null for the others. */
  names: Record<string, string> | null;
  /**
   * The person's role there, as a key the console words: an academy persona (`coach`, `staff`,
   * `family`, `athlete`, else `member`), an organization role (`owner`, `admin`, `viewer`) or an
   * official's role (`inspector`, `chairman` …).
   */
  role: string;
  /** The address it opens on (`elitesports.academorix.com`), or null when it has none yet. */
  host: string | null;
  /** A public https logo, or null. */
  logoUrl: string | null;
}

const KIND_ORDER: Readonly<Record<MyRealmKind, number>> = {
  academy: 0,
  organization: 1,
  authority: 2,
};

/** Academies, then organizations, then authorities; by name within each; ties by id. */
export function orderRealms(realms: readonly MyRealmWire[]): MyRealmWire[] {
  return [...realms].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
}
