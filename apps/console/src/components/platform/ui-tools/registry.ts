import {
  isRecordType,
  UI_LISTS,
  type UI_ROUTES,
  type UI_SHEETS,
  type UiCreateFlow,
  type UiListId,
  type UiRouteId,
  type UiSheetKind,
} from "@academorix/domain";

import { OPEN_ACCOUNT_EVENT, OPEN_HELP_EVENT, OPEN_PALETTE_EVENT } from "../events";
import { recordHref } from "../records/record-links";

/*
 * The console's side of the UI registry (ADR 0037 §2): route ids → react-router paths, named
 * sheets → the window event that opens them, create flows → their create page, and records
 * through `recordHref` (records/record-links.ts). Pure, so `scripts/__tests__/ui-tools.test.mjs` checks it;
 * the domain's `ui-actions.test.ts` checks that every console id in the catalogue is mapped here.
 * The types make a missing console route a compile error too.
 */

type ConsoleOnly<T extends Record<string, { apps: readonly string[] }>> = {
  [K in keyof T as "console" extends T[K]["apps"][number] ? K : never]: string;
};

/** Ask the Sidekick settings drawer (in the assistant panel) to open. */
export const OPEN_SIDEKICK_SETTINGS_EVENT = "academorix:open-sidekick-settings";

export const CONSOLE_ROUTES: ConsoleOnly<typeof UI_ROUTES> = {
  home: "/",
  "schedule.calendar": "/schedule/calendar",
  "attendance.registers": "/attendance/registers",
  "people.athletes": "/people/athletes",
  "people.guardians": "/people/guardians",
  "people.staff": "/people/staff",
  "people.documents": "/people/documents",
  "teams.list": "/teams",
  "enrollment.registrations": "/enrollment/registrations",
  "finance.overview": "/finance/overview",
  "finance.invoices": "/finance/invoices",
  "finance.payments": "/finance/payments",
  "communication.messages": "/communication/messages",
  "communication.announcements": "/communication/announcements",
  "studio.boards": "/studio",
  "development.goals": "/development/goals",
  "competition.fixtures": "/competition/fixtures",
  "reports.home": "/reports",
  "settings.home": "/settings",
  "settings.notifications": "/settings/notifications",
};

export const CONSOLE_SHEETS: ConsoleOnly<typeof UI_SHEETS> = {
  sidekick_settings: OPEN_SIDEKICK_SETTINGS_EVENT,
  help: OPEN_HELP_EVENT,
  search: OPEN_PALETTE_EVENT,
  account: OPEN_ACCOUNT_EVENT,
};

export const CONSOLE_CREATE: Record<UiCreateFlow, string> = {
  athlete: "/people/athletes/new",
  team: "/teams/new",
  session: "/schedule/calendar/new",
  invoice: "/finance/invoices/new",
  lead: "/enrollment/leads/new",
  campaign: "/marketing/campaigns/new",
  staff_invite: "/people/staff/invite",
};

/** The console path of a route id, or null when the console has no such place. */
export function routePath(id: UiRouteId): string | null {
  return Object.hasOwn(CONSOLE_ROUTES, id) ? (CONSOLE_ROUTES as Record<string, string>)[id]! : null;
}

/** The window event that opens a named sheet in the console, or null. */
export function sheetEvent(kind: UiSheetKind): string | null {
  return Object.hasOwn(CONSOLE_SHEETS, kind)
    ? (CONSOLE_SHEETS as Record<string, string>)[kind]!
    : null;
}

/** Ids the server hands out; anything else never becomes a path. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Where a resolved record opens (its page, or its list with the drawer open), or null. */
export function recordPath(kind: string, id: string): string | null {
  if (!isRecordType(kind) || !SAFE_ID.test(id)) return null;
  return recordHref(kind, id);
}

/**
 * A list with one filter or search set, keeping the rest of the address bar: the table reads
 * `?f.<filter>=` and `?q=` (crud/url-state.ts), so Back undoes it and the view stays shareable.
 */
export function listPath(
  list: UiListId,
  change: { filter: string; value: string } | { search: string },
  current: { pathname: string; search: string },
): string | null {
  const base = routePath(UI_LISTS[list].route);
  if (!base) return null;
  const params = new URLSearchParams(current.pathname === base ? current.search : "");
  params.delete("page");
  if ("search" in change) {
    if (change.search) params.set("q", change.search);
    else params.delete("q");
  } else params.set(`f.${change.filter}`, change.value);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

/** The route id of a console path (the sidebar's `nav.<route id>` anchors), or null. */
export function routeIdOfPath(path: string): UiRouteId | null {
  const bare = path.split(/[?#]/)[0] ?? path;
  for (const [id, p] of Object.entries(CONSOLE_ROUTES)) if (p === bare) return id as UiRouteId;
  return null;
}
