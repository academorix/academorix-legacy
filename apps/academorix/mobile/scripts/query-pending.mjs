/**
 * Row 4.24: a screen waiting on a query shows a designed loading, offline and error state. A bare
 * `<ListSkeleton />` as the whole "not ready yet" branch stays up forever when the fetch fails or
 * the device is offline; `QueryPending` (src/components/ui/screen.tsx) shows the skeleton and then the
 * right state. Allowed: a skeleton passed to `QueryState`'s `skeleton` prop.
 */
const BARE = /(?:return|pending=\{|\?|&&)\s*<ListSkeleton\b/;

/** 1-based lines of `source` that use a bare skeleton as a screen's pending branch. */
export const bareSkeletonLines = (source) =>
  source
    .split("\n")
    .flatMap((line, i) => (BARE.test(line) && !/skeleton=\{/.test(line) ? [i + 1] : []));

/** `path:line` offenders among `files` ({ [relativePath]: source }), sorted. */
export const findBareSkeletons = (files) =>
  Object.entries(files)
    .filter(
      ([rel]) =>
        rel.endsWith(".tsx") && !rel.includes(".test.") && rel !== "src/components/ui/screen.tsx",
    )
    .flatMap(([rel, src]) => bareSkeletonLines(src).map((l) => `${rel}:${l}`))
    .sort();
