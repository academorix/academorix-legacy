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

/** A short stable digest (FNV-1a) of a request: the same input replays, an edited one is a new write. */
export function payloadDigest(payload: unknown): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(payload)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}
