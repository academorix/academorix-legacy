/*
 * Pure helpers of the Reports home (R1-76): which tabs the page has and which one the address
 * names. The tab ids are an address contract (the navigation links to `?tab=reports`, `?tab=saved`,
 * `?tab=schedules`), so they never change. Structural types, no imports, so a node:test file can
 * run it directly.
 */

export const REPORT_TABS = ["overview", "reports", "saved", "schedules", "exports"] as const;

export type ReportTab = (typeof REPORT_TABS)[number];

/** The tabs this person sees: Exports reads the audit log, so it needs `audit.view`. */
export function tabsFor(can: { history: boolean }): ReportTab[] {
  return REPORT_TABS.filter((t) => t !== "exports" || can.history);
}

/** The tab the `?tab=` value names, or Overview for nothing, an unknown word or a hidden tab. */
export function pickTab(raw: string | null, can: { history: boolean }): ReportTab {
  return tabsFor(can).find((t) => t === raw) ?? "overview";
}

/**
 * The address after a tab change: only the tab. The old tab's table keeps its search, sort and page
 * in the address, and the next tab's table would read them as its own.
 */
export function tabAddress(tab: ReportTab): { tab: ReportTab } {
  return { tab };
}
