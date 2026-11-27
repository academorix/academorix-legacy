/*
 * The row a press changed in a single-selection list: the key that joined the selection, or, when the press was on
 * the row that was already selected (a toggle, the list is allowed to end up empty), the key that left it.
 */
export function pressedKey(
  before: ReadonlySet<string>,
  after: "all" | ReadonlySet<string | number>,
): string | undefined {
  if (after === "all") return undefined;
  for (const k of after) if (!before.has(String(k))) return String(k);
  for (const k of before) if (!after.has(k)) return k;
  return undefined;
}
