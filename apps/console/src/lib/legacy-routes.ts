/*
 * Spec 051 D1 / §88 — console URLs before the canonical domain prefixes, and where each now
 * lives. Pure data (no JSX) so `scripts/legacy-routes.test.mjs` can import it. The router
 * mounts a `<Navigate replace>` on every `LEGACY_ROUTE_PATHS` entry and the route gate lets
 * these URLs through to it. Kept for one release after Phase 2, then removed with this file.
 *
 * Segment-aware prefixes: "/athletes/ath_1/transfer?enrollment=e" → "/people/athletes/ath_1/
 * transfer?enrollment=e". The more specific entry must come first.
 */
export const LEGACY_PREFIXES: readonly (readonly [legacy: string, canonical: string])[] = [
  // Academy
  ["/structure", "/academy/organizations"],
  ["/regions", "/academy/regions"],
  ["/seasons", "/academy/seasons"],
  ["/facilities", "/academy/facilities"],
  // People
  ["/athletes", "/people/athletes"],
  ["/families", "/people/guardians"],
  ["/staff", "/people/staff"],
  ["/coaches", "/people/coaches"],
  ["/people/links", "/people/global-id"],
  ["/documents", "/people/documents"],
  // Schedule ("/schedule" itself is special-cased below)
  ["/schedule/bookings", "/schedule/facility-bookings"],
  ["/schedule/new", "/schedule/calendar/new"],
];

/** React Router paths (relative to the console root) that only redirect. */
export const LEGACY_ROUTE_PATHS: readonly string[] = [
  "schedule",
  ...LEGACY_PREFIXES.map(([legacy]) => `${legacy.slice(1)}/*`),
];

/** The canonical URL (path + query) for a legacy one, or null when `pathname` is not legacy. */
export function canonicalPath(pathname: string, search = ""): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/schedule") {
    // The old "Training" item was the schedule's list view.
    const query = new URLSearchParams(search);
    if (query.get("view") !== "list") return `/schedule/calendar${search}`;
    query.delete("view");
    const rest = query.toString();
    return `/schedule/training${rest ? `?${rest}` : ""}`;
  }
  for (const [legacy, canonical] of LEGACY_PREFIXES)
    if (path === legacy || path.startsWith(`${legacy}/`))
      return canonical + path.slice(legacy.length) + search;
  return null;
}
