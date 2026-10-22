/*
 * Moving a scope node rewrites every stored path under it: `new || subpath(path, nlevel(old))`.
 * Postgres refuses that subpath for the node's own path (offset = length, "invalid positions"),
 * so the moved node itself is set directly.
 */

/** SQL for `column` rebased from `old` to `new`; bind `rebaseParams(old, new)` in its place. */
export const rebaseSql = (column: string): string =>
  `CASE WHEN ${column} = ?::ltree THEN ?::ltree ELSE ?::ltree || subpath(${column}, nlevel(?::ltree)) END`;

export const rebaseParams = (oldPath: string, newPath: string): string[] => [
  oldPath,
  newPath,
  newPath,
  oldPath,
];
