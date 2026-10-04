import type { ModuleKey } from "@academorix/api";

import { moduleOn } from "./config";
import { useLiveModulesVersion } from "./remote-config";

/*
 * Mobile routes → module flags (`MODULE_FLAGS` in @academorix/api). The first matching prefix
 * wins, so list the more specific paths first. A path with no entry is always available.
 *
 * One rule for hidden modules: the entry is not offered — every tab, card, row or button that
 * leads into a module checks `useModuleOn(key)` / `useRouteOn(path)` and renders nothing when
 * it is off (so it never fetches either) — and a route reached anyway (a deep link, a stale push) is replaced by the
 * "Coming soon" screen (`app/coming-soon.tsx`, wired in `app/_layout.tsx`) — never a screen
 * on demo data. Paths are expo-router pathnames (route groups like `(plans)` are not in them).
 */
const ROUTE_MODULES: readonly (readonly [prefix: string, module: ModuleKey])[] = [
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
  ["/refund", "payments"],
  ["/orders", "payments"],
  ["/competition", "competition"],
  ["/development", "performance"],
  ["/documents", "documents"],
  ["/enrollment", "enrollment"],
  ["/events", "schedule"],
  ["/calendar-subscribe", "schedule"],
  ["/facilities", "facilities"],
  ["/footbar", "wearables"],
  ["/front-desk", "frontDesk"],
  ["/goals", "goals"],
  ["/athlete/goals", "goals"],
  ["/messages", "messages"],
  ["/players", "athletes"],
  ["/teams", "teams"],
  ["/medical/team", "medical"],
  // Full medical profiles / cards / edits: the pilot is medical STATUS only.
  ["/medical", "medicalRecords"],
  ["/safety/medical-edit", "medicalRecords"],
  ["/safety/medical", "medicalRecords"],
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

/** The module to show "Coming soon" for at this path, or null when it is available. */
export function hiddenModuleAt(path: string): ModuleKey | null {
  const key = moduleForPath(path);
  return key !== null && !moduleOn(key) ? key : null;
}

/** Whether a route is available here (its module is on, or it belongs to none). */
export const routeOn = (path: string): boolean => hiddenModuleAt(path) === null;

/**
 * Whether an entry point into `key` may be offered. Re-renders when the live module set from
 * the Member Config changes (spec 042), so a module pulled remotely disappears without a reload.
 */
export function useModuleOn(key: ModuleKey): boolean {
  useLiveModulesVersion();
  return moduleOn(key);
}

/** `useModuleOn` for a link target: `useRouteOn("/wallet")`. */
export function useRouteOn(path: string): boolean {
  useLiveModulesVersion();
  return routeOn(path);
}
