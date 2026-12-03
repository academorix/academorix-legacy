import type { ModuleKey } from "@academorix/api";

import { moduleOn } from "./config.function";

/*
 * Console routes → module flags (`MODULE_FLAGS` in @academorix/api). The first matching prefix
 * wins, so list the more specific paths first. A path with no entry is always available
 * (overview, settings, profile).
 *
 * One rule for hidden modules, everywhere: the nav and ⌘K do not list them, and opening one by
 * link shows the "Coming soon" page (`ComingSoonPage`) — never a screen on demo data.
 */
const ROUTE_MODULES: readonly (readonly [prefix: string, module: ModuleKey])[] = [
  // academy
  ["/academy/organizations", "structure"],
  ["/academy/regions", "regions"],
  ["/academy/seasons", "seasons"],
  ["/settings/sports", "sports"],
  ["/academy/facilities", "facilities"],
  ["/schedule/facility-bookings", "bookings"],
  ["/schedule/private-sessions", "privateSessions"],
  ["/schedule", "schedule"],
  // people
  ["/people/athletes", "athletes"],
  ["/people/guardians", "families"],
  ["/people/staff", "staff"],
  ["/people/coaches", "coaches"],
  ["/people/global-id", "globalIds"],
  ["/people/documents", "documents"],
  // teams
  ["/teams/rosters", "rosters"],
  ["/teams/trials", "trials"],
  ["/teams", "teams"],
  ["/enrollment", "enrollment"],
  // attendance
  ["/attendance/registers", "attendance"],
  // Check-in runs on the desk's board and check-in actions.
  ["/attendance/check-in", "frontDesk"],
  ["/attendance/analytics", "attendanceAnalytics"],
  // development
  ["/development/goals", "goals"],
  ["/development/performance", "performance"],
  ["/development/pathways", "pathways"],
  ["/development/awards", "awards"],
  ["/development/team-load", "wearables"],
  ["/development/suggestions", "wearables"],
  ["/settings/integrations/footbar", "wearables"],
  // Curricula are Coach Studio's pages (/studio/curricula), so "/studio" gates them; the old
  // /development/curricula only redirects there (legacy-routes.ts).
  ["/studio", "studio"],
  ["/competition", "competition"],
  // health & safety
  ["/health/medical", "medical"],
  ["/health/incidents", "incidents"],
  ["/health/safeguarding", "safeguarding"],
  ["/health/credentials", "credentials"],
  ["/health/consents", "consents"],
  ["/health/access-log", "accessLog"],
  ["/health/emergency", "emergency"],
  ["/health/pickup", "pickup"],
  // money
  ["/finance/memberships", "memberships"],
  ["/finance/pricing", "memberships"],
  ["/finance/booking-policies", "memberships"],
  ["/finance/entitlements", "memberships"],
  ["/finance/exceptions", "memberships"],
  ["/settings/memberships", "memberships"],
  ["/finance/expenses", "expenses"],
  ["/finance/payroll", "payroll"],
  ["/finance/overview", "financeOps"],
  ["/finance/payouts", "payments"],
  ["/finance", "invoices"],
  ["/commerce/orders", "payments"],
  ["/commerce/refunds", "payments"],
  ["/commerce/returns", "financeOps"],
  ["/commerce/disputes", "financeOps"],
  ["/commerce/cases", "financeOps"],
  ["/commerce/wallets", "financeOps"],
  ["/commerce/discounts", "financeOps"],
  ["/commerce/payment-plans", "financeOps"],
  // communication
  ["/communication/announcements", "announcements"],
  ["/communication/notifications", "announcements"],
  ["/settings/notifications", "announcements"],
  ["/communication/messages", "messages"],
  ["/communication/community", "community"],
  // marketing (spec 048) — promotional, separate from communication
  // Showcase (spec 059) sits under Marketing but has its own module.
  ["/marketing/showcase", "showcase"],
  // Media day portraits (ACA-867): its own module, off until the privacy assessment is signed.
  ["/marketing/media-day", "mediaday"],
  ["/marketing", "marketing"],
  // workforce (ACA-937): tasks, checklists, templates, hours to pay
  ["/workforce", "workforce"],
  ["/reports", "reports"],
  ["/front-desk", "frontDesk"],
];

/** Routes whose module can't be a prefix (a param in the middle). Checked before the prefixes. */
const ROUTE_PATTERNS: readonly (readonly [pattern: RegExp, module: ModuleKey])[] = [
  // Writing a medical clearance from an incident (medical STATUS is the pilot, not records).
  [/^\/health\/incidents\/[^/]+\/clearance$/, "medicalRecords"],
];

const bare = (path: string) => (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";

/** The module a console path belongs to, or null (always available). */
export function moduleForPath(path: string): ModuleKey | null {
  const p = bare(path);
  for (const [re, key] of ROUTE_PATTERNS) if (re.test(p)) return key;
  for (const [prefix, key] of ROUTE_MODULES)
    if (p === prefix || p.startsWith(`${prefix}/`)) return key;
  return null;
}

/** Whether a console path is shown in this build (nav, ⌘K and the route gate ask this). */
export function pathEnabled(path: string): boolean {
  const key = moduleForPath(path);
  return key === null || moduleOn(key);
}
