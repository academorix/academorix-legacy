import type { LayoutOverview, LayoutOverviewRole } from "@academorix/domain";

import { HOME_KINDS } from "../studio/role-home-model";
import { arrangeRows } from "../../platform/shell/rail/layout-model";
import type { RailLabel } from "../../platform/shell/rail/rail-model";

/*
 * Settings › General › Layout (G5, ACA-1249), pure. The server counts what the academy changed
 * (`useLayoutOverview`: shared views per list, dashboards and their widgets, each role's starting
 * rail; `useSavedReportSummary`: shared saved reports); this model only arranges those figures for
 * the page: the four totals, one row per place a change applies to, and where each one is
 * customised. The one figure the server cannot know is how many rail pages a role's default moved:
 * the standard order is the console's own nav (`buildRail`), so the page passes it in and
 * `movedPages` compares. Nothing here decides who may see the page (the server and the settings
 * shell do).
 */

/** Where the academy's rail and its role defaults are arranged: a route drawer over this page. */
export const LAYOUT_PAGE_HREF = "/settings/layout";
export const ARRANGE_HREF = `${LAYOUT_PAGE_HREF}/arrange`;
/** The Arrange drawer with one role's default picked (role keys are ids). */
export const arrangeRoleHref = (role: string) => `${ARRANGE_HREF}/${encodeURIComponent(role)}`;
/** Dashboards are customised on the dashboard itself (Customise dashboard on Home). */
export const DASHBOARDS_HREF = "/";
/** Shared saved reports live on the Reports page. */
export const REPORTS_HREF = "/reports";

export interface LayoutTotals {
  views: number;
  dashboards: number;
  railItems: number;
  widgets: number;
}

export interface LayoutRow extends LayoutTotals {
  /** `academy`, or `role:<key>`. */
  id: string;
  kind: "academy" | "role";
  /** The console role key of a role row. */
  role: string | null;
  /** Rail pages the role's default hides and moves (a role row; 0 on the academy row). */
  hidden: number;
  moved: number;
  /** Places on the role's top bar (a role row; 0 on the academy row). */
  topbar: number;
  /** Where this row's changes are made. */
  href: string;
}

export interface LayoutSummary {
  totals: LayoutTotals;
  /** Lists with a shared view, the Reports page counting as one list when it shares any. */
  lists: number;
  /** Dashboard ids with an academy layout, in the server's order. */
  dashboardIds: string[];
  /** Dashboards the widgets sit on. */
  widgetDashboards: number;
  hidden: number;
  moved: number;
  /** One row per place with a change: the academy first, then each role by key. */
  rows: LayoutRow[];
  /** Anything differs from the standard console. */
  changed: boolean;
}

/**
 * The fewest moves that turn `standard` into `saved`, over the ids both know: the ids outside the
 * longest run that is already in standard order. Moving one page to the top is one move, not a
 * shift of every page under it.
 */
export function fewestMoves(standard: readonly string[], saved: readonly string[]): number {
  const rank = new Map<string, number>();
  standard.forEach((id, i) => rank.set(id, i));
  const seq: number[] = [];
  for (const id of saved) {
    const r = rank.get(id);
    if (r !== undefined) seq.push(r);
  }
  // Longest increasing subsequence (patience sorting).
  const tails: number[] = [];
  for (const x of seq) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((tails[mid] ?? 0) < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return seq.length - tails.length;
}

/**
 * Rail pages and sections a role's default moved from the standard order (`rail`: the console's
 * standard rail, every page). A section moves inside its rail label, a page inside its section.
 */
export function movedPages(role: LayoutOverviewRole, rail: readonly RailLabel[]): number {
  const standard = arrangeRows(rail, null);
  const saved = arrangeRows(rail, {
    v: 1,
    sections: role.sections,
    pages: role.pages,
    hidden: [],
    topbar: [],
    settings: [],
  });
  let moved = 0;
  const labels = [...new Set(standard.map((s) => s.label))];
  for (const label of labels)
    moved += fewestMoves(
      standard.filter((s) => s.label === label).map((s) => s.id),
      saved.filter((s) => s.label === label).map((s) => s.id),
    );
  for (const section of standard) {
    const mine = saved.find((s) => s.id === section.id);
    if (mine)
      moved += fewestMoves(
        section.pages.map((p) => p.id),
        mine.pages.map((p) => p.id),
      );
  }
  return moved;
}

/** The page's figures from the server's counts. `rail` is the standard rail (every page). */
export function layoutSummary(
  overview: LayoutOverview,
  sharedReports: number,
  rail: readonly RailLabel[],
): LayoutSummary {
  const views = overview.views + sharedReports;
  const academy: LayoutRow = {
    id: "academy",
    kind: "academy",
    role: null,
    views,
    dashboards: overview.dashboards.length,
    railItems: 0,
    widgets: overview.widgets,
    hidden: 0,
    moved: 0,
    topbar: 0,
    href: overview.dashboards.length || !views ? DASHBOARDS_HREF : REPORTS_HREF,
  };
  const roles: LayoutRow[] = overview.roles.map((r) => {
    const moved = movedPages(r, rail);
    return {
      id: `role:${r.role}`,
      kind: "role",
      role: r.role,
      views: 0,
      dashboards: 0,
      railItems: r.hidden + moved,
      widgets: 0,
      hidden: r.hidden,
      moved,
      topbar: r.topbar,
      href: arrangeRoleHref(r.role),
    };
  });
  // A role the server lists saved something (a rail order, hidden pages or top bar places).
  const rows = [academy, ...roles].filter(
    (row) => row.kind === "role" || row.views + row.dashboards + row.widgets > 0,
  );
  const sum = (pick: (r: LayoutRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  const totals: LayoutTotals = {
    views: sum((r) => r.views),
    dashboards: sum((r) => r.dashboards),
    railItems: sum((r) => r.railItems),
    widgets: sum((r) => r.widgets),
  };
  return {
    totals,
    lists: overview.lists.length + (sharedReports > 0 ? 1 : 0),
    dashboardIds: overview.dashboards.map((d) => d.id),
    widgetDashboards: overview.dashboards.filter((d) => d.widgets > 0).length,
    hidden: sum((r) => r.hidden),
    moved: sum((r) => r.moved),
    rows,
    changed: rows.length > 0,
  };
}

/** The catalogue key that names a dashboard (a role home, else the development overview). */
export function dashboardNameKey(id: string): string {
  if (HOME_KINDS.some((k) => k === id)) return `console.home.kind.${id}`;
  if (id === "development") return "nav.item.development-overview";
  return id;
}
