/** Case- and accent-insensitive match of a search box against an academy's name or address. */
export function matchesAcademy(query: string, a: { name: string; slug: string }): boolean {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const q = fold(query.trim());
  return !q || fold(a.name).includes(q) || fold(a.slug).includes(q);
}

/** Case- and accent-insensitive match of a search box against any of a row's text fields. */
export function matchesText(
  query: string,
  ...fields: readonly (string | null | undefined)[]
): boolean {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const q = fold(query.trim());
  return !q || fields.some((f) => !!f && fold(f).includes(q));
}

/** The Academies list plan filter: every plan, one plan id, or academies with no plan record. */
export type PlanFilter = "all" | "none" | (string & {});

export function matchesPlan(plan: string | null, filter: PlanFilter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return plan === null;
  return plan === filter;
}

/** The distinct non-empty values of a text field, sorted, for a filter built from what a list holds. */
export function distinctSorted(values: readonly (string | null | undefined)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
}

/** The Academies list region filter (ADR 0046): every region, or one region id. */
export type RegionFilter = "all" | (string & {});

export function matchesRegion(dataRegion: string, filter: RegionFilter): boolean {
  return filter === "all" || dataRegion === filter;
}
