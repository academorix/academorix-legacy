/*
 * Spec 051 D1 / §88 — console URLs before the canonical domain prefixes, and where each now
 * lives. Pure data (no JSX) so `scripts/__tests__/legacy-routes.test.mjs` can import it. The router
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
  // Coach Studio (StudioMap2, 28 Nov 2026): the drill library and curricula came back under Studio.
  ["/development/drills", "/studio/drills"],
  ["/development/curricula", "/studio/curricula"],
  // Health (task 3.3): ratios & pickup left Settings for the Health domain.
  ["/settings/safeguarding", "/health/pickup"],
  // Finance + commerce (task 4.2; "/finance" itself is special-cased below)
  ["/finance/new", "/finance/invoices/new"],
  ["/settings/memberships", "/finance/memberships/plans"],
  ["/orders", "/commerce/orders"],
  ["/refunds", "/commerce/refunds"],
  ["/returns", "/commerce/returns"],
  ["/disputes", "/commerce/disputes"],
  ["/cases", "/commerce/cases"],
  ["/wallets", "/commerce/wallets"],
  ["/discounts", "/commerce/discounts"],
  ["/payment-plans", "/commerce/payment-plans"],
  // Communication (task 5.2)
  ["/announcements", "/communication/announcements"],
  ["/messages", "/communication/messages"],
  ["/notifications/log", "/communication/notifications/log"],
];

/**
 * Competition's own pages (task 3.5, Match Day, match video); any other "/competition/…" was a
 * competitions URL. A page missing here would read as legacy, and the route gate waves legacy
 * URLs through ungated (`scripts/__tests__/legacy-routes.test.mjs` checks every router page against it).
 */
const COMPETITION_PAGES = new Set([
  "competitions",
  "fixtures",
  "standings",
  "history",
  "ladders",
  "match-live",
  "match-reports",
  "video",
]);

/** React Router paths (relative to the console root) that only redirect. */
export const LEGACY_ROUTE_PATHS: readonly string[] = [
  "schedule",
  "finance",
  // Ranks below every competition/<page> route: only old URLs land here.
  "competition/*",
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
  if (path === "/finance") {
    // The old invoices list lived here: a link with a query (?payer=, ?open=, ?status=) still
    // means invoices; the bare area URL lands on the overview, Finance's first entry.
    if (search && search !== "?") return `/finance/invoices${search}`;
    return "/finance/overview";
  }
  if (path === "/competition" || path.startsWith("/competition/")) {
    // The competitions list was the area root: "/competition/new", "/competition/cmp_1".
    const segment = path.split("/")[2];
    if (segment !== undefined && COMPETITION_PAGES.has(segment)) return null;
    return `/competition/competitions${path.slice("/competition".length)}${search}`;
  }
  // "/orders?tab=payments" was the old Payments entry.
  if (path === "/orders" && /[?&]tab=payments(&|$)/.test(search)) return "/finance/payments";
  for (const [legacy, canonical] of LEGACY_PREFIXES)
    if (path === legacy || path.startsWith(`${legacy}/`))
      return canonical + path.slice(legacy.length) + search;
  return null;
}
