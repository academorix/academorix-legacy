/**
 * The structure step's rows: every named branch with its city, the rows that lack a city, and how
 * many rows are over the plan limit (`over`). Rows are never dropped: the screen refuses to
 * continue in words while `over` is above zero, so nothing the person typed disappears silently.
 */
export function branchRows(
  names: readonly string[],
  cities: readonly string[],
  max: number | null,
): { rows: { name: string; city: string }[]; missing: number[]; over: number } {
  const rows = names
    .map((b, i) => ({ name: b.trim(), city: (cities[i] ?? "").trim() }))
    .filter((r) => r.name);
  const missing = names.flatMap((b, i) => (b.trim() && !(cities[i] ?? "").trim() ? [i] : []));
  const over = max === null ? 0 : Math.max(0, rows.length - max);
  return { rows, missing, over };
}

/** A short stable digest (FNV-1a) of a request: the same input replays, an edited one is a new write. */
export function payloadDigest(payload: unknown): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(payload)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}
