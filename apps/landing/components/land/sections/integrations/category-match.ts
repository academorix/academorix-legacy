/**
 * The category picker's search, pure so a node test can read it: case and accent insensitive
 * "contains" over the option labels, so a search in any script behaves the same.
 */
export interface CategoryOption {
  id: string;
  label: string;
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function matchOptions(
  options: readonly CategoryOption[],
  query: string,
): readonly CategoryOption[] {
  const needle = fold(query.trim());
  return needle ? options.filter((o) => fold(o.label).includes(needle)) : options;
}

/**
 * The category after the picker reports a key. A commit with nothing chosen (Enter on an empty field,
 * a cleared input) reports null or an empty key: that keeps the current category. Picking the
 * "all" option from the list is a real key and passes.
 */
export function nextCategory(
  current: string,
  incoming: string | number | null | undefined,
): string {
  if (incoming === null || incoming === undefined || String(incoming) === "") return current;
  return String(incoming);
}

/**
 * The option Enter should choose while the visitor types: the first match, and none while the typed
 * words are empty (Enter on an empty field is a no-op, never "choose the first option").
 */
export function firstMatchId(
  options: readonly CategoryOption[],
  typed: string | null,
): string | undefined {
  if (typed === null || typed.trim() === "") return undefined;
  return matchOptions(options, typed)[0]?.id;
}
