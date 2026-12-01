// Academorix file contract:
// Purpose: the Ops Academies list's saved views (board OpsAcademies, ACA-2633): the views every
//   operator has (All, On trial, Past due, Founding offer), the views an operator saves (filters,
//   sort and the columns shown), which view the list shows now, the columns control and the sort.
// Boundary: pure; a saved view holds filter words, a column id and column ids, never an academy or
//   a person. Saved views live in this browser (like the Leads list's layout), read back through
//   `parseSavedViews`, which drops anything it does not recognise.
// Runtime: browser
// Governing contract: apps/academorix/docs/src/internal/adr/0015-ops-console.md

import { BILLINGS, LIFECYCLES, type Billing, type Lifecycle } from "./lifecycle.function.ts";

/* ---------------------------------------------------------------- columns */

/** The list's columns, in order. */
export const ACADEMY_COLUMNS = [
  "name",
  "slug",
  "lifecycle",
  "billing",
  "plan",
  "monthly",
  "trialEnds",
  "athletes",
  "staffLogins",
  "lastActive",
  "owner",
  "country",
  "region",
  "created",
  "actions",
] as const;
export type AcademyColumn = (typeof ACADEMY_COLUMNS)[number];

/** Columns the columns control never hides: the academy's name and its row actions. */
export const FIXED_COLUMNS: ReadonlySet<AcademyColumn> = new Set(["name", "actions"]);

/** The columns the control offers (every column but the fixed ones), in list order. */
export const HIDEABLE_COLUMNS: readonly AcademyColumn[] = ACADEMY_COLUMNS.filter(
  (c) => !FIXED_COLUMNS.has(c),
);

/** Whether `v` is one of `allowed` (a type guard, so stored words are never trusted unchecked). */
const isOneOf = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
  allowed.some((a) => a === v);

const isColumn = (v: unknown): v is AcademyColumn => isOneOf(v, ACADEMY_COLUMNS);

/** The columns shown, in list order: every column the view does not hide (fixed ones always). */
export function shownColumns(hidden: readonly AcademyColumn[]): AcademyColumn[] {
  const off = new Set(hidden);
  return ACADEMY_COLUMNS.filter((c) => FIXED_COLUMNS.has(c) || !off.has(c));
}

/** The hidden columns for a set the columns control now shows (fixed ones are never hidden). */
export function hiddenFromShown(shown: Iterable<string>): AcademyColumn[] {
  const on = new Set(shown);
  return HIDEABLE_COLUMNS.filter((c) => !on.has(c));
}

/* ---------------------------------------------------------------- sort */

/** Columns the list sorts by (pressing the header). */
export const SORTABLE_COLUMNS = [
  "name",
  "plan",
  "monthly",
  "athletes",
  "lastActive",
  "created",
] as const satisfies readonly AcademyColumn[];
export type SortColumn = (typeof SORTABLE_COLUMNS)[number];

export interface AcademySort {
  column: SortColumn;
  direction: "ascending" | "descending";
}

export const isSortColumn = (v: unknown): v is SortColumn => isOneOf(v, SORTABLE_COLUMNS);

/** What a row offers the sort (the list's academy, as far as sorting needs it). */
export interface SortableAcademy {
  name: string;
  plan: string | null;
  createdAt: string;
  usage: { athletes: number | null };
  monthly?: { amountMinor: number } | null;
  lastActiveAt?: string | null;
}

type Key = string | number | null;

function sortKey(a: SortableAcademy, column: SortColumn): Key {
  switch (column) {
    case "name":
      return a.name;
    case "plan":
      return a.plan;
    case "monthly":
      return a.monthly ? a.monthly.amountMinor : null;
    case "athletes":
      return a.usage.athletes;
    case "lastActive":
      return a.lastActiveAt ? Date.parse(a.lastActiveAt) : null;
    case "created":
      return Date.parse(a.createdAt);
  }
}

/**
 * The rows in the view's order (a copy). An unknown value (no plan, not read, nobody active) goes
 * last in both directions; ties keep the name order, so a page never reshuffles.
 */
export function sortAcademies<T extends SortableAcademy>(
  rows: readonly T[],
  sort: AcademySort | null,
  collator: Intl.Collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }),
): T[] {
  const byName = (a: T, b: T) => collator.compare(a.name, b.name);
  if (!sort) return [...rows];
  const flip = sort.direction === "descending" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = sortKey(a, sort.column);
    const y = sortKey(b, sort.column);
    if (x === null || y === null || Number.isNaN(x) || Number.isNaN(y)) {
      const xMissing = x === null || Number.isNaN(x);
      const yMissing = y === null || Number.isNaN(y);
      if (xMissing !== yMissing) return xMissing ? 1 : -1;
      return byName(a, b);
    }
    const cmp =
      typeof x === "string" && typeof y === "string"
        ? collator.compare(x, y)
        : Number(x) - Number(y);
    return cmp === 0 ? byName(a, b) : cmp * flip;
  });
}

/* ---------------------------------------------------------------- view state */

/** Everything a view sets: the filters, the sort and the hidden columns. */
export interface AcademiesViewState {
  lifecycle: Lifecycle | "all";
  billing: Billing | "all";
  /** "all", "none" (no plan) or a plan id. */
  plan: string;
  /** "all" or a data region id. */
  region: string;
  /** Only academies holding a founding offer. */
  founding: boolean;
  sort: AcademySort | null;
  hidden: AcademyColumn[];
}

export const DEFAULT_VIEW_STATE: Readonly<AcademiesViewState> = {
  lifecycle: "all",
  billing: "all",
  plan: "all",
  region: "all",
  founding: false,
  sort: null,
  hidden: [],
};

/** A view's filters (what a built-in view sets). */
export type ViewFilters = Pick<
  AcademiesViewState,
  "lifecycle" | "billing" | "plan" | "region" | "founding"
>;

/** The views every operator has (board: All, On trial, Past due, Founding offer). */
export const BUILT_IN_VIEWS = ["all", "trial", "pastDue", "founding"] as const;
export type BuiltInView = (typeof BUILT_IN_VIEWS)[number];

/** The filters a built-in view sets (it keeps the sort and the columns the operator chose). */
export function builtInFilters(view: BuiltInView): ViewFilters {
  const all: ViewFilters = {
    lifecycle: "all",
    billing: "all",
    plan: "all",
    region: "all",
    founding: false,
  };
  if (view === "trial") return { ...all, billing: "trial" };
  if (view === "pastDue") return { ...all, billing: "pastDue" };
  if (view === "founding") return { ...all, founding: true };
  return all;
}

const sameFilters = (a: ViewFilters, b: ViewFilters) =>
  a.lifecycle === b.lifecycle &&
  a.billing === b.billing &&
  a.plan === b.plan &&
  a.region === b.region &&
  a.founding === b.founding;

const sameSort = (a: AcademySort | null, b: AcademySort | null) =>
  a === b || (!!a && !!b && a.column === b.column && a.direction === b.direction);

const sameHidden = (a: readonly AcademyColumn[], b: readonly AcademyColumn[]) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((c) => y.has(c));
};

/** A view an operator saved: its own id, a name they typed and the state it restores. */
export interface SavedView {
  id: string;
  name: string;
  state: AcademiesViewState;
}

/**
 * The view the list shows now, so it reads as selected: a saved view whose filters, sort and
 * columns all match, else a built-in view whose filters match, else null (the operator changed
 * something since: "Save as a view" offers to keep it).
 */
export function currentView(
  state: AcademiesViewState,
  saved: readonly SavedView[],
): { kind: "saved"; id: string } | { kind: "builtIn"; id: BuiltInView } | null {
  for (const v of saved)
    if (
      sameFilters(state, v.state) &&
      sameSort(state.sort, v.state.sort) &&
      sameHidden(state.hidden, v.state.hidden)
    )
      return { kind: "saved", id: v.id };
  for (const id of BUILT_IN_VIEWS)
    if (sameFilters(state, builtInFilters(id))) return { kind: "builtIn", id };
  return null;
}

/* ---------------------------------------------------------------- saved views in this browser */

/** Where this browser keeps the operator's saved views. */
export const SAVED_VIEWS_KEY = "academorix.ops.academies.views";
/** The most views kept; saving one more replaces nothing and is refused by `canSaveView`. */
export const MAX_SAVED_VIEWS = 12;
/** A view's name: 1 to 40 characters after trimming. */
export const VIEW_NAME_MAX = 40;

/** The name as kept, or null when it is empty or too long. */
export function viewName(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  return name.length === 0 || name.length > VIEW_NAME_MAX ? null : name;
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  isOneOf(v, allowed) ? v : fallback;

/** A stored object's own fields, or null for anything that is not a plain object. */
const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v))
    : null;

const LIFECYCLE_WORDS: readonly (Lifecycle | "all")[] = ["all", ...LIFECYCLES, "unknown"];
const BILLING_WORDS: readonly (Billing | "all")[] = ["all", ...BILLINGS, "none"];

/** One stored state read back; anything unrecognised falls back to the default for that part. */
export function parseViewState(raw: unknown): AcademiesViewState {
  const o = record(raw) ?? {};
  const s = record(o.sort);
  const text = (v: unknown) =>
    typeof v === "string" && v.length > 0 && v.length <= 64 ? v : "all";
  return {
    lifecycle: pick(o.lifecycle, LIFECYCLE_WORDS, "all"),
    billing: pick(o.billing, BILLING_WORDS, "all"),
    plan: text(o.plan),
    region: text(o.region),
    founding: o.founding === true,
    sort:
      s && isSortColumn(s.column)
        ? {
            column: s.column,
            direction: s.direction === "descending" ? "descending" : "ascending",
          }
        : null,
    hidden: Array.isArray(o.hidden)
      ? [...new Set(o.hidden.filter(isColumn))].filter((c) => !FIXED_COLUMNS.has(c))
      : [],
  };
}

/** The saved views read back from storage: malformed entries are dropped, never shown. */
export function parseSavedViews(raw: string | null | undefined): SavedView[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: SavedView[] = [];
  const ids = new Set<string>();
  for (const v of data) {
    const r = record(v);
    if (!r) continue;
    const { id, name, state } = r;
    const kept = typeof name === "string" ? viewName(name) : null;
    if (typeof id !== "string" || !/^v[\w-]{1,40}$/.test(id) || ids.has(id) || !kept) continue;
    ids.add(id);
    out.push({ id, name: kept, state: parseViewState(state) });
    if (out.length === MAX_SAVED_VIEWS) break;
  }
  return out;
}

export const serializeSavedViews = (views: readonly SavedView[]): string =>
  JSON.stringify(views.map(({ id, name, state }) => ({ id, name, state })));

/** Whether a view under this name can be saved: a new name needs a free place. */
export function canSaveView(views: readonly SavedView[], name: string): boolean {
  const kept = viewName(name);
  if (!kept) return false;
  const same = views.some((v) => v.name.toLocaleLowerCase() === kept.toLocaleLowerCase());
  return same || views.length < MAX_SAVED_VIEWS;
}

/**
 * Saves the state under a name: a view of the same name (any case) is updated in place and keeps
 * its id; otherwise a new view with `id` is added at the end. Unchanged when it can't be saved.
 */
export function saveView(
  views: readonly SavedView[],
  name: string,
  state: AcademiesViewState,
  id: string,
): SavedView[] {
  const kept = viewName(name);
  if (!kept || !canSaveView(views, kept)) return [...views];
  const copy: AcademiesViewState = { ...state, hidden: [...state.hidden] };
  const at = views.findIndex((v) => v.name.toLocaleLowerCase() === kept.toLocaleLowerCase());
  if (at >= 0) return views.map((v, i) => (i === at ? { ...v, name: kept, state: copy } : v));
  return [...views, { id, name: kept, state: copy }];
}

export const removeView = (views: readonly SavedView[], id: string): SavedView[] =>
  views.filter((v) => v.id !== id);
