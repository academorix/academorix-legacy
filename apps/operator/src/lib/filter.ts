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

export const SEGMENTS = ["trial", "active", "pastDue", "readOnly", "suspended", "setup"] as const;
export type Segment = (typeof SEGMENTS)[number];

/** Where an academy stands commercially, for the Academies filter (suspension wins, then billing). */
export function segmentOf(
  a: { status: string; planStatus: string | null },
  billingStatus: string | null,
): Segment {
  if (a.status === "suspended" || a.status === "closing") return "suspended";
  if (a.status === "setup") return "setup";
  if (billingStatus === "past_due" || billingStatus === "unpaid") return "pastDue";
  if (a.planStatus === "trialing") return "trial";
  if (a.planStatus === "read_only") return "readOnly";
  return "active";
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
