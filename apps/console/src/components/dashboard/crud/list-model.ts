/*
 * The list page's pure rules (R1-12): which saved view a tab sits on and whether it has
 * "Changed", the address keys that sit beside the table's own (`view`, `layout`, `group`), the
 * fixed order of a row's menu and its two quick icons, grouping rows, and what Esc does.
 * No React here: `list-model.test.ts` runs it.
 */
import { sameState, type TableView, type TableViewState } from "./table-memory";

/** The built-in first tab: every row, nothing applied. */
export const ALL_VIEW = "__all";

export type ListLayout = "table" | "cards" | "board" | "calendar";
export const LIST_LAYOUTS: readonly ListLayout[] = ["table", "cards", "board", "calendar"];

export interface ListUrlExtras {
  /** The saved view the tabs sit on (`?view=`, ui.md 5g.3). Absent = the built-in first tab. */
  view?: string;
  /** Absent = Table. */
  layout?: ListLayout;
  /** A column id to group by. */
  group?: string;
}

/** The address keys of the list page that are not the table's own search, filters, sort or page. */
export const LIST_URL_KEYS = ["view", "layout", "group"] as const;

export function readListUrl(params: URLSearchParams): ListUrlExtras {
  const out: ListUrlExtras = {};
  const view = params.get("view");
  if (view) out.view = view.slice(0, 80);
  const layout = params.get("layout");
  if (LIST_LAYOUTS.includes(layout as ListLayout)) out.layout = layout as ListLayout;
  const group = params.get("group");
  if (group) out.group = group.slice(0, 64);
  return out;
}

/** `params` with the list keys replaced; the defaults (first tab, Table, no group) are never written. */
export function writeListUrl(params: URLSearchParams, extras: ListUrlExtras): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of LIST_URL_KEYS) next.delete(k);
  if (extras.view && extras.view !== ALL_VIEW) next.set("view", extras.view);
  if (extras.layout && extras.layout !== "table") next.set("layout", extras.layout);
  if (extras.group) next.set("group", extras.group);
  return next;
}

/** The state a tab stands for: the defaults for the first tab, a personal view's own state. */
export function tabState(
  views: readonly TableView[],
  id: string,
  defaults: TableViewState,
): TableViewState | null {
  if (id === ALL_VIEW) return defaults;
  const v = views.find((x) => x.id === id);
  return v ? { filters: v.filters, search: v.search, sort: v.sort, hidden: v.hidden } : null;
}

/**
 * "Changed": the tab is on a view, and what is on screen no longer matches it. A tab that no
 * longer exists (a deleted view in an old link) is never "Changed".
 */
export function isChanged(
  views: readonly TableView[],
  tab: string,
  current: TableViewState,
  defaults: TableViewState,
  allValue: string,
): boolean {
  const base = tabState(views, tab, defaults);
  return base ? !sameState(current, base, allValue) : false;
}

/** A tab id from the address that exists, else the first tab. */
export function resolveTab(views: readonly TableView[], id: string | undefined): string {
  return id && views.some((v) => v.id === id) ? id : ALL_VIEW;
}

// --- the row menu ---------------------------------------------------------------------------

/** The fixed order of a row menu: open, edit, reach, copy, the rest as declared, danger last. */
const ROW_ORDER = ["open", "view", "edit", "message", "assign", "copy", "export", "download"];
/** The ids that may become quick icons when no action asks to be. */
const QUICK_IDS = new Set(["open", "view", "edit", "message"]);

const rank = (id: string) => {
  const i = ROW_ORDER.indexOf(id);
  return i < 0 ? ROW_ORDER.length : i;
};

/** Stable: actions of the same rank keep their declared order; danger actions go last. */
export function orderRowActions<A extends { id: string; tone?: "danger" }>(
  actions: readonly A[],
): A[] {
  return actions
    .map((a, i) => ({ a, i }))
    .sort((x, y) => {
      const dx = x.a.tone === "danger" ? 1 : 0;
      const dy = y.a.tone === "danger" ? 1 : 0;
      return dx - dy || rank(x.a.id) - rank(y.a.id) || x.i - y.i;
    })
    .map((x) => x.a);
}

/**
 * The two quick icons shown on hover: the actions that ask for it (`quick`), else the first
 * open / edit / message ones that have an icon. Never a danger action, never a not-now one.
 */
export function quickActions<
  A extends {
    id: string;
    tone?: "danger";
    icon?: unknown;
    quick?: boolean;
    notNow?: string | null;
  },
>(ordered: readonly A[], max = 2): A[] {
  const live = ordered.filter((a) => a.tone !== "danger" && a.icon && !a.notNow);
  const asked = live.filter((a) => a.quick);
  const picked = asked.length ? asked : live.filter((a) => QUICK_IDS.has(a.id));
  return picked.slice(0, max);
}

// --- grouping -------------------------------------------------------------------------------

export interface RowGroup<T> {
  key: string;
  rows: T[];
}

/** Rows split by `by(row)` in the order the groups first appear; an empty key is "" (the "None" group, last). */
export function groupRows<T>(rows: readonly T[], by: (row: T) => string): RowGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = by(r).trim();
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  }
  const groups = [...map].map(([key, list]) => ({ key, rows: list }));
  return [...groups.filter((g) => g.key !== ""), ...groups.filter((g) => g.key === "")];
}

// --- footer ---------------------------------------------------------------------------------

/** The footer's count line: "1–20 of 214", or the selection beside it when rows are selected. */
export function footerCounts(
  current: number,
  pageSize: number,
  total: number,
  selected: number,
): { from: number; to: number; total: number; selected: number } {
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
  return { from, to: Math.min(current * pageSize, total), total, selected };
}

// --- keys -----------------------------------------------------------------------------------

/**
 * Esc on a list: clears the selection, but only when nothing else wants the key (a dialog,
 * a menu, a field being typed in) and there is a selection to clear.
 */
export function escapeAction(state: {
  selectedCount: number;
  overlayOpen: boolean;
  typing: boolean;
  handled: boolean;
}): "clear" | "none" {
  if (state.handled || state.overlayOpen || state.typing) return "none";
  return state.selectedCount > 0 ? "clear" : "none";
}
