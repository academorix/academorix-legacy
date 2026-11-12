/*
 * T16: a route-overlay drawer is a child route of its page (`/teams` → `/teams/import`), so the
 * URL under an open drawer is not the page's own. Anything that belongs to the page (its "Get
 * started" tips, its ⓘ) must keep reading the page, or the page behind the drawer changes.
 */

/**
 * Route paths whose children are pages of their own, not drawers over them: walking up from a
 * child stops here. `/` is the shell's root layout; `/settings` is the settings layout.
 */
export const LAYOUT_PATHS: ReadonlySet<string> = new Set(["/", "/settings"]);

const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

/**
 * The deepest matched route path that `lookup` knows, walking up through nested child routes
 * (the overlays open on a page) but never into a layout. `paths` are the pathnames of the route
 * matches, outermost first (react-router `useMatches()`).
 */
export function pageUnderOverlays<T>(
  paths: readonly string[],
  lookup: (path: string) => T | undefined,
  layouts: ReadonlySet<string> = LAYOUT_PATHS,
): T | undefined {
  const distinct = paths.map(trim).filter((p, i, all) => i === 0 || p !== all[i - 1]);
  for (let i = distinct.length - 1; i >= 0; i--) {
    const path = distinct[i]!;
    if (i !== distinct.length - 1 && layouts.has(path)) return undefined;
    const hit = lookup(path);
    if (hit !== undefined) return hit;
  }
  return undefined;
}
