/*
 * App tabs in the desktop app (ACA-760, C17; plan R1-34 "App tabs", board `Desktop`): the rules of the tab
 * strip, kept pure so they are unit-tested (`app-tabs-model.test.ts`). A tab is a console ROUTE (a path), never
 * a person's data: it keeps the path and the page's own title words only. The strip is per window, restored at
 * the next launch from the device's own storage (never the server, never a log), and has no more than
 * `MAX_TABS` tabs. Opening a path that is already open activates that tab instead of making a twin
 * (`duplicate` makes one on purpose). Closing the active tab activates its neighbour, the next one first; the
 * last tab is never closed (a window always has a page). Pinned tabs sit first, are never closed by "close
 * others" and keep their order.
 */
export const MAX_TABS = 12;

export interface AppTab {
  id: string;
  /** The route, with its query: the same shape `useLocation` gives. Never an absolute URL. */
  path: string;
  /** The page's own title (a label, never typed text). */
  title: string;
  pinned: boolean;
}

export interface AppTabsState {
  tabs: readonly AppTab[];
  activeId: string;
}

let counter = 0;
/** A tab id: unique inside a window, not stable across launches (the path is what is restored). */
export const newTabId = (): string => `tab-${Date.now().toString(36)}-${(counter++).toString(36)}`;

/** A route the strip may hold: starts with one slash, no scheme, no host, no protocol-relative start. */
export function isTabPath(path: string): boolean {
  return /^\/(?!\/)/.test(path) && !/[\s\\]/.test(path) && !path.includes("://");
}

/** Pinned tabs first (their own order kept), then the others in theirs. */
function sorted(tabs: readonly AppTab[]): AppTab[] {
  return [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
}

export function initialTabs(path: string, title: string, id = newTabId()): AppTabsState {
  const safe = isTabPath(path) ? path : "/";
  return { tabs: [{ id, path: safe, title, pinned: false }], activeId: id };
}

/** Open a route: activate the tab that has it, else add one at the end and activate it (at the cap: refused). */
export function openTab(
  state: AppTabsState,
  path: string,
  title: string,
  id = newTabId(),
): AppTabsState {
  if (!isTabPath(path)) return state;
  const existing = state.tabs.find((t) => t.path === path);
  if (existing) return { ...state, activeId: existing.id };
  if (state.tabs.length >= MAX_TABS) return state;
  return { tabs: sorted([...state.tabs, { id, path, title, pinned: false }]), activeId: id };
}

/** A second tab on the same route, on purpose, right after the original. */
export function duplicateTab(state: AppTabsState, id: string, newId = newTabId()): AppTabsState {
  const at = state.tabs.findIndex((t) => t.id === id);
  if (at < 0 || state.tabs.length >= MAX_TABS) return state;
  const copy: AppTab = { ...state.tabs[at]!, id: newId, pinned: false };
  const tabs = [...state.tabs.slice(0, at + 1), copy, ...state.tabs.slice(at + 1)];
  return { tabs: sorted(tabs), activeId: newId };
}

export function activateTab(state: AppTabsState, id: string): AppTabsState {
  return state.tabs.some((t) => t.id === id) ? { ...state, activeId: id } : state;
}

/** Close a tab; the last one stays. The active tab's neighbour (next, else previous) takes over. */
export function closeTab(state: AppTabsState, id: string): AppTabsState {
  const at = state.tabs.findIndex((t) => t.id === id);
  if (at < 0 || state.tabs.length <= 1) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  if (state.activeId !== id) return { ...state, tabs };
  const next = tabs[Math.min(at, tabs.length - 1)]!;
  return { tabs, activeId: next.id };
}

/** Close every tab but this one and the pinned ones; this one becomes active. */
export function closeOthers(state: AppTabsState, id: string): AppTabsState {
  if (!state.tabs.some((t) => t.id === id)) return state;
  const tabs = state.tabs.filter((t) => t.id === id || t.pinned);
  return { tabs, activeId: id };
}

/** Pin or unpin: pinned tabs move to the front, the rest keep their order. */
export function setPinned(state: AppTabsState, id: string, pinned: boolean): AppTabsState {
  if (!state.tabs.some((t) => t.id === id)) return state;
  return {
    ...state,
    tabs: sorted(state.tabs.map((t) => (t.id === id ? { ...t, pinned } : t))),
  };
}

/** Move a tab to a position inside its own group (pinned stays among pinned, others among others). */
export function moveTab(state: AppTabsState, id: string, toIndex: number): AppTabsState {
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return state;
  const group = state.tabs.filter((t) => t.pinned === tab.pinned);
  const from = group.findIndex((t) => t.id === id);
  const to = Math.max(0, Math.min(group.length - 1, toIndex));
  if (from === to) return state;
  const moved = [...group];
  moved.splice(from, 1);
  moved.splice(to, 0, tab);
  const pinned = tab.pinned ? moved : state.tabs.filter((t) => t.pinned);
  const others = tab.pinned ? state.tabs.filter((t) => !t.pinned) : moved;
  return { ...state, tabs: [...pinned, ...others] };
}

/** The active tab follows the router: the route changed inside a tab, so that tab now holds it. */
export function navigateActive(state: AppTabsState, path: string, title: string): AppTabsState {
  if (!isTabPath(path)) return state;
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === state.activeId ? { ...t, path, title } : t)),
  };
}

/** What is stored on the device: paths, titles and pins only (ids are made again on restore). */
export interface StoredTabs {
  tabs: { path: string; title: string; pinned: boolean }[];
  active: number;
}

export function toStored(state: AppTabsState): StoredTabs {
  return {
    tabs: state.tabs.map(({ path, title, pinned }) => ({ path, title, pinned })),
    active: Math.max(
      0,
      state.tabs.findIndex((t) => t.id === state.activeId),
    ),
  };
}

/** Restore from storage, trusting nothing: a bad record is a single tab on `fallback`. */
export function fromStored(raw: unknown, fallback: { path: string; title: string }): AppTabsState {
  const rec = raw as Partial<StoredTabs> | null;
  const rows = Array.isArray(rec?.tabs) ? rec.tabs : [];
  const tabs: AppTab[] = [];
  for (const r of rows) {
    if (tabs.length >= MAX_TABS) break;
    const row = r as { path?: unknown; title?: unknown; pinned?: unknown };
    if (typeof row?.path !== "string" || !isTabPath(row.path)) continue;
    if (tabs.some((t) => t.path === row.path)) continue;
    tabs.push({
      id: newTabId(),
      path: row.path,
      title: typeof row.title === "string" ? row.title.slice(0, 120) : row.path,
      pinned: row.pinned === true,
    });
  }
  if (tabs.length === 0) return initialTabs(fallback.path, fallback.title);
  const ordered = sorted(tabs);
  const wanted = Number.isInteger(rec?.active) ? (rec!.active as number) : 0;
  const active = tabs[Math.min(Math.max(0, wanted), tabs.length - 1)]!;
  return { tabs: ordered, activeId: active.id };
}
