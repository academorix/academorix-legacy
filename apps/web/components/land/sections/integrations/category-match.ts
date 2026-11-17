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
