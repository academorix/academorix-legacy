import type { ModuleKey } from "@academorix/api";

/*
 * Mobile routes → module flags (`MODULE_FLAGS` in @academorix/api). The first matching prefix
 * wins, so list the more specific paths first. A path with no entry is always available.
 *
 * Every module is on in production except the ones in `PILOT_OFF_MODULES`: `community` (waits for
 * the owner's signature), `globalIds` (the person registry is not set up), `wearables` (Footbar
 * is configured, off until an operator turns it on), `mediaday` (waits for its privacy
 * assessment) and `showcase` (waits for its video renderer and DPIA addendum); the modules D2
 * (ACA-2011) cut for the Oryx pilot are on again since the owner's "all on now" (28 Nov 2026,
 * FIG-88), and `workforce` (the clock and the work phone below) since the CTO's ruling of
 * 2 Dec 2026 (FIG-88, all features ON for 14 Dec). A module with
 * `pilot: false` in `MODULE_FLAGS`, or one an operator turned off for an academy, starts hidden;
 * a route reached anyway is replaced by the Coming soon screen.
 */
export const ROUTE_MODULES: readonly (readonly [prefix: string, module: ModuleKey])[] = [
  ["/coach/plans", "studio"],
  ["/studio", "studio"],
  ["/my-role", "studio"],
  ["/academorix-id", "globalIds"],
  ["/announcements", "announcements"],
  ["/notifications", "announcements"],
  ["/attendance", "attendance"],
  ["/cases", "financeOps"],
  ["/return", "financeOps"],
  ["/wallet", "financeOps"],
  // The membership Wallet pass sheet sits with the family wallet: same module, so a hidden wallet
  // hides the pass sheet and the safety hub's pass row too.
  ["/wallet-pass", "financeOps"],
  ["/refund", "payments"],
  ["/orders", "payments"],
  ["/competition", "competition"],
  // Video analysis (phase 5a): a match's numbers sit with the fixtures.
  ["/match", "competition"],
  ["/development", "performance"],
  // Pitch-side test entry (offline-queued) records performance tests.
  ["/tests", "performance"],
  ["/documents", "documents"],
  ["/enrollment", "enrollment"],
  ["/events", "schedule"],
  ["/calendar-subscribe", "schedule"],
  ["/facilities", "facilities"],
  ["/private-sessions", "privateSessions"],
  ["/footbar", "wearables"],
  ["/front-desk", "frontDesk"],
  ["/staff/approval", "frontDesk"],
  // The work phone and the clock (ACA-2486) are workforce screens; an inspector's visit is not (a
  // visit is confirmed without the phone check where workforce is off).
  ["/staff/work-phone", "workforce"],
  ["/staff/clock", "workforce"],
  ["/staff/expense", "expenses"],
  ["/staff/expense-new", "expenses"],
  ["/staff/clearance", "medicalRecords"],
  // Staff push landings (row 15.12).
  ["/staff/registration", "enrollment"],
  ["/staff/incident", "incidents"],
  ["/goals", "goals"],
  ["/athlete/goals", "goals"],
  ["/messages", "messages"],
  ["/community", "community"],
  ["/players", "athletes"],
  ["/teams", "teams"],
  ["/medical/team", "medical"],
  ["/safety/medical-edit", "medicalRecords"],
  ["/safety/medical", "medicalRecords"],
  ["/medical", "medicalRecords"],
  // Full medical profiles / cards / edits: the pilot is medical STATUS only.
  ["/safety/incidents", "incidents"],
  ["/safety/incident", "incidents"],
  ["/safety/report-incident", "incidents"],
  ["/safety/concern", "raiseConcern"],
  ["/safety/access", "accessLog"],
  ["/safety/consents", "consents"],
  ["/safety/alerts", "emergency"],
  ["/safety/roll-call", "emergency"],
  ["/safety", "pickup"],
  ["/invoices", "invoices"],
  ["/pay", "invoices"],
  ["/payment-methods", "invoices"],
];

const bare = (path: string) => (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";

/** The module a mobile route belongs to, or null (always available). */
export function moduleForPath(path: string): ModuleKey | null {
  const p = bare(path);
  for (const [prefix, key] of ROUTE_MODULES)
    if (p === prefix || p.startsWith(`${prefix}/`)) return key;
  return null;
}
