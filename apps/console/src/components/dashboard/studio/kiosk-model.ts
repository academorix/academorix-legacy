import type { DashboardWidgetInstance } from "@academorix/domain";

/*
 * Kiosk mode for a dashboard (R1-33): the dashboard full screen on a wall or a spare screen.
 * Pure TypeScript, tested by `kiosk-model.test.ts`. A wall is read by anyone in the room, so only
 * widgets on the allow-list below go on it: figures and charts that name no person and show no
 * money, medical or safeguarding detail. Every other widget is left out altogether (never shown,
 * not even as "no access"), whatever the viewer may see on their own screen. A widget is added to
 * the list only after checking it prints no person's name and no money. Three listed widgets carry
 * money for a finance viewer on their own screen (academy.kpis: collected and overdue;
 * academy.branches: the collected and overdue columns; desk.kpis: payments due); each drops it
 * when `useIsKiosk()` is true (kiosk-privacy.tsx), so the wall shows the rest.
 */

/** The widgets a wall may show (aggregates only). */
export const KIOSK_SAFE_WIDGETS: ReadonlySet<string> = new Set([
  "academy.kpis",
  "academy.attendance",
  "academy.funnel",
  "academy.branches",
  "academy.sessionFill",
  "academy.engagement",
  "coach.kpis",
  "desk.kpis",
  "development.kpis",
  "enrolment.kpis",
  "enrolment.funnel",
  "enrolment.sources",
  "marketing.kpis",
  "marketing.channels",
]);

/** How often a kiosk refetches what it shows. */
export const KIOSK_REFRESH_MS = 60_000;

/** "Sam Khan" becomes "Sam"; one word or empty stays as it is. */
export function firstName(full: string | null | undefined): string {
  const name = (full ?? "").trim();
  if (!name) return "";
  return name.split(/\s+/)[0]!;
}

interface KioskWidget {
  id: string;
  permission?: string;
}

/**
 * The layout entries a kiosk shows: those on the allow-list that the viewer also holds the
 * permission for. (Anything else is dropped, not announced.)
 */
export function kioskLayout<L extends Pick<DashboardWidgetInstance, "id">>(
  layout: readonly L[],
  widgets: readonly KioskWidget[],
  holds: (permission: string) => boolean,
): L[] {
  const byId = new Map(widgets.map((w) => [w.id, w]));
  return layout.filter((l) => {
    const w = byId.get(l.id);
    if (!w || !KIOSK_SAFE_WIDGETS.has(w.id)) return false;
    return !w.permission || holds(w.permission);
  });
}

/** Refresh only while the screen is visible (a hidden tab is not read by anyone). */
export const kioskRefreshDue = (visibility: "visible" | "hidden" | "prerender"): boolean =>
  visibility === "visible";
