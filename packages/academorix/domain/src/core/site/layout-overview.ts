import {
  validateConsoleLayoutRoleDefaults,
  type ConsoleLayoutRoleDefaults,
  type ConsoleLayoutValue,
} from "../ui/console-layout";
import { validateDashboardLayouts, type DashboardLayoutsValue } from "../ui/dashboard-layouts";
import { validateSharedTableViews, type SharedTableViewsValue } from "../ui/table-layouts";

/*
 * Layout overview (G5, ACA-1249): what an academy changed from the standard console, counted from
 * the academy's own (tenant scope) values of three settings keys:
 *
 *   tables.sharedViews               views the academy shares with every member, per list
 *   dashboard.layouts                the academy's default layout of each dashboard it customised
 *   appearance.layout.roleDefaults   the academy's starting rail and top bar per console role
 *
 * Pure: the settings service reads the values and answers this summary; the console only draws it.
 * Ids and counts only (never a view's label or filters). A value that fails its validator counts as
 * nothing changed, the same rule the console applies when it reads it. Lists come back sorted by id,
 * so the same values always give the same answer.
 */

/** One list (table) with the views the academy shares on it. */
export interface LayoutOverviewList {
  /** The list's id (`athletes`, `invoices`, …): the console names it. */
  table: string;
  /** Shared views on it. */
  views: number;
  /** The academy picked one of them as the list's default. */
  hasDefault: boolean;
}

/** One dashboard whose academy default differs from the built-in layout. */
export interface LayoutOverviewDashboard {
  /** The Dashboard Studio id (`overview`, `coach`, `finance`, …). */
  id: string;
  /** Widgets the academy's layout shows on it. */
  widgets: number;
}

/** One console role's starting layout, as the academy saved it. */
export interface LayoutOverviewRole {
  /** The console role key (`owner`, `admin`, `coach`, …). */
  role: string;
  /** Rail pages the role's default hides. */
  hidden: number;
  /** Places on the role's top bar. */
  topbar: number;
  /** Rail sections in the saved order (section ids), so the console can count what moved. */
  sections: string[];
  /** Per section, its pages in the saved order (nav item ids). */
  pages: Record<string, string[]>;
}

export interface LayoutOverview {
  /** Every shared view, on every list. */
  views: number;
  lists: LayoutOverviewList[];
  dashboards: LayoutOverviewDashboard[];
  /** Widgets on every customised dashboard. */
  widgets: number;
  roles: LayoutOverviewRole[];
}

export const EMPTY_LAYOUT_OVERVIEW: LayoutOverview = {
  views: 0,
  lists: [],
  dashboards: [],
  widgets: 0,
  roles: [],
};

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const isSharedViews = (v: unknown): v is SharedTableViewsValue =>
  validateSharedTableViews(v) === null;
const isDashboards = (v: unknown): v is DashboardLayoutsValue =>
  validateDashboardLayouts(v) === null;
const isRoleDefaults = (v: unknown): v is ConsoleLayoutRoleDefaults =>
  validateConsoleLayoutRoleDefaults(v) === null;

/** Lists with at least one shared view; an invalid value is none. */
function listsOf(value: unknown): LayoutOverviewList[] {
  if (!isSharedViews(value)) return [];
  return Object.entries(value.tables)
    .filter(([, t]) => t.views.length > 0)
    .map(([table, t]) => ({
      table,
      views: t.views.length,
      hasDefault: t.defaultViewId !== undefined,
    }))
    .sort((a, b) => byId(a.table, b.table));
}

/** Dashboards the academy saved a default layout for; an invalid value is none. */
function dashboardsOf(value: unknown): LayoutOverviewDashboard[] {
  if (!isDashboards(value)) return [];
  return Object.entries(value.dashboards)
    .map(([id, d]) => ({ id, widgets: d.widgets.length }))
    .sort((a, b) => byId(a.id, b.id));
}

/** A role layout that says nothing (saved, then emptied) is not a change. */
const saysSomething = (l: ConsoleLayoutValue) =>
  l.sections.length > 0 ||
  l.hidden.length > 0 ||
  l.topbar.length > 0 ||
  Object.values(l.pages).some((p) => p.length > 0);

/** Roles with a saved starting layout; an invalid value is none. */
function rolesOf(value: unknown): LayoutOverviewRole[] {
  if (!isRoleDefaults(value)) return [];
  return Object.entries(value.roles)
    .filter(([, l]) => saysSomething(l))
    .map(([role, l]) => ({
      role,
      hidden: l.hidden.length,
      topbar: l.topbar.length,
      sections: [...l.sections],
      pages: Object.fromEntries(Object.entries(l.pages).map(([s, p]) => [s, [...p]])),
    }))
    .sort((a, b) => byId(a.role, b.role));
}

/**
 * The overview of the academy's own values. Pass each key's tenant-scope value as stored (or
 * `undefined` when the academy never set it); the built-in defaults are "nothing changed".
 */
export function summariseLayout(input: {
  sharedViews: unknown;
  dashboards: unknown;
  roleDefaults: unknown;
}): LayoutOverview {
  const lists = listsOf(input.sharedViews);
  const dashboards = dashboardsOf(input.dashboards);
  return {
    views: lists.reduce((n, l) => n + l.views, 0),
    lists,
    dashboards,
    widgets: dashboards.reduce((n, d) => n + d.widgets, 0),
    roles: rolesOf(input.roleDefaults),
  };
}
