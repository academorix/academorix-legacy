import type { Persona, UI_ROUTES, UI_SHEETS, UiActionName, UiRouteId } from "@academorix/domain";

/*
 * Mobile's side of the UI registry (ADR 0037 §2): the same route ids and sheet kinds as the
 * console, mapped to expo-router pathnames (an extension of `chat/blocks-model.ts` `blockRoute`).
 * A tab route depends on the persona (a family's schedule is /family/schedule, a coach's
 * /coach/schedule); null there means "not in this persona's app" and the action answers
 * `unavailable`. Pure (registry.test.ts); the domain's `ui-actions.test.ts` checks every mobile
 * id in the catalogue is mapped here and nothing console-only is.
 */

type MobileOnly<T extends Record<string, { apps: readonly string[] }>, V> = {
  [K in keyof T as "mobile" extends T[K]["apps"][number] ? K : never]: V;
};

type ByPersona = string | Partial<Record<Persona, string>>;

export const MOBILE_ROUTES: MobileOnly<typeof UI_ROUTES, ByPersona> = {
  home: { coach: "/coach", family: "/family", athlete: "/athlete", staff: "/staff" },
  "schedule.calendar": {
    coach: "/coach/schedule",
    family: "/family/schedule",
    athlete: "/athlete/schedule",
  },
  "people.athletes": { coach: "/coach/roster", staff: "/staff/athletes" },
  "people.documents": "/documents",
  "finance.invoices": { family: "/family/payments" },
  "communication.messages": "/messages",
  "communication.announcements": "/announcements",
  "studio.boards": { coach: "/coach/plans" },
  "development.goals": { athlete: "/athlete/goals", coach: "/goals/team" },
  "competition.fixtures": "/competition",
  "settings.home": "/settings",
  "settings.notifications": "/notifications/preferences",
  "notifications.inbox": "/notifications",
  "help.home": "/help",
  tours: "/tours",
};

export const MOBILE_SHEETS: MobileOnly<typeof UI_SHEETS, string> = {
  sidekick_settings: "/ai/settings",
  help: "/help",
};

/** Record screens (the same table as `blockRoute`, plus orders). */
export const MOBILE_RECORDS: Readonly<Record<string, string>> = {
  athlete: "/players/[id]",
  team: "/teams/[id]",
  session: "/events/[id]",
  invoice: "/invoices/[id]",
  board: "/studio/board/[id]",
  order: "/orders/[id]",
};

/** Ask-first actions open these screens after the person's "yes" (they pick there). */
export const MOBILE_ASK_FIRST: Partial<Record<UiActionName, string>> = {
  switch_academy: "/switch-academy",
  switch_scope: "/switch-scope",
  start_device_sign_in: "/security/passkeys",
};

export interface MobileTarget {
  pathname: string;
  params?: Record<string, string>;
}

/** Where a route id opens for this persona, or null. */
export function mobileRoute(id: UiRouteId, persona: Persona | null): MobileTarget | null {
  if (!Object.hasOwn(MOBILE_ROUTES, id)) return null;
  const v = (MOBILE_ROUTES as Record<string, ByPersona>)[id]!;
  const pathname = typeof v === "string" ? v : persona ? v[persona] : undefined;
  return pathname ? { pathname } : null;
}

/** Where a named sheet opens, or null. */
export function mobileSheet(kind: string): MobileTarget | null {
  return Object.hasOwn(MOBILE_SHEETS, kind)
    ? { pathname: (MOBILE_SHEETS as Record<string, string>)[kind]! }
    : null;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Where a resolved record opens, or null (a kind without a mobile screen, a bad id). */
export function mobileRecord(kind: string, id: string): MobileTarget | null {
  const pathname = Object.hasOwn(MOBILE_RECORDS, kind) ? MOBILE_RECORDS[kind] : undefined;
  if (!pathname || !SAFE_ID.test(id)) return null;
  return { pathname, params: { id } };
}
