/*
 * The pure part of RecordRoute: which of the four things a record route shows, given what the
 * query has returned and whether the id was found in it.
 */
export type RecordGate = "error" | "loading" | "missing" | "ready";

export function recordGate(q: { isError: boolean; hasData: boolean }, found: boolean): RecordGate {
  if (q.isError) return "error";
  if (!q.hasData) return "loading";
  return found ? "ready" : "missing";
}
