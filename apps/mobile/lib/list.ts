/**
 * Classes for one row of a virtualised list drawn as a single bordered card (spec 050, 19.1).
 * A FlatList renders rows one by one, so the card's border and rounded corners are split across
 * them: every row draws its sides, the first one the top, the last one the bottom. Rows still
 * draw their own dividers. Pure: unit-tested in node (lib/list.test.ts).
 */
export function groupedCellClass(index: number, count: number): string {
  const first = index === 0 ? " rounded-t-md border-t" : "";
  const last = index === count - 1 ? " rounded-b-md border-b" : "";
  return `overflow-hidden border-x border-border bg-surface${first}${last}`;
}
