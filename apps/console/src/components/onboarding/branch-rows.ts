/** The structure step's rows: named branches with their city, plus the rows that lack one. */
export function branchRows(
  names: readonly string[],
  cities: readonly string[],
  max: number | null,
): { rows: { name: string; city: string }[]; missing: number[] } {
  const rows = names
    .map((b, i) => ({ name: b.trim(), city: (cities[i] ?? "").trim() }))
    .filter((r) => r.name)
    .slice(0, max ?? undefined);
  const missing = names.flatMap((b, i) => (b.trim() && !(cities[i] ?? "").trim() ? [i] : []));
  return { rows, missing };
}
