import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Athletes list filters + saved views. Built-in views are coded; your own views are a
 * per-browser convenience (localStorage) — nothing is shared or sent to the server.
 */

/** The "all" value for single-choice filters. */
export const ALL = "all";

export interface AthleteFilters {
  /** ALL = current athletes (archived hidden); "everyone" includes archived. */
  status: string;
  sportKey: string;
  teamId: string;
  branchScopeId: string;
  eligibility: string;
  /** ALL | "expiring" | "expired" | "any" */
  documentAlert: string;
}

export const NO_FILTERS: AthleteFilters = {
  status: ALL,
  sportKey: ALL,
  teamId: ALL,
  branchScopeId: ALL,
  eligibility: ALL,
  documentAlert: ALL,
};

export interface SavedView {
  id: string;
  name: string;
  /** Built-ins: the catalog key for `name` (translate with `t()`; `name` is the English fallback). */
  nameKey?: AcademorixMessageKey;
  filters: AthleteFilters;
  builtIn?: boolean;
}

export const BUILT_IN_VIEWS: readonly SavedView[] = [
  {
    id: "current",
    name: "Current athletes",
    nameKey: "console.athletes.list.currentAthletes",
    filters: NO_FILTERS,
    builtIn: true,
  },
  {
    id: "action",
    name: "Needs action",
    nameKey: "console.athletes.views.needsAction",
    filters: { ...NO_FILTERS, eligibility: "action_needed" },
    builtIn: true,
  },
  {
    id: "ineligible",
    name: "Ineligible",
    nameKey: "console.athletes.eligibility.ineligible",
    filters: { ...NO_FILTERS, eligibility: "ineligible" },
    builtIn: true,
  },
  {
    id: "documents",
    name: "Document alerts",
    nameKey: "console.athletes.views.documentAlerts",
    filters: { ...NO_FILTERS, documentAlert: "any" },
    builtIn: true,
  },
  {
    id: "suspended",
    name: "Suspended",
    nameKey: "console.athletes.status.suspended",
    filters: { ...NO_FILTERS, status: "suspended" },
    builtIn: true,
  },
  {
    id: "archived",
    name: "Archived",
    nameKey: "console.athletes.status.archived",
    filters: { ...NO_FILTERS, status: "archived" },
    builtIn: true,
  },
];

export const sameFilters = (a: AthleteFilters, b: AthleteFilters) =>
  (Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]).every((k) => a[k] === b[k]);

/** Old localStorage key for legacy athlete views. */
export const LEGACY_VIEWS_KEY = "academorix.athletes.views";

/**
 * Import views from the old localStorage format.
 * Accepts an array of { id, name, filters }, keeps entries with string id and name,
 * merges filters over NO_FILTERS, drops non-string filter values, caps at 20.
 */
export function importLegacyViews(
  raw: unknown,
): { id: string; label: string; filters: Record<string, string> }[] {
  if (!Array.isArray(raw)) return [];

  const result: { id: string; label: string; filters: Record<string, string> }[] = [];

  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;

    if (typeof e.id !== "string" || typeof e.name !== "string") continue;
    if (!e.id || !e.name) continue;

    const filters: Record<string, string> = { ...NO_FILTERS };

    if (typeof e.filters === "object" && e.filters !== null) {
      for (const [key, value] of Object.entries(e.filters as Record<string, unknown>)) {
        if (typeof value === "string") {
          filters[key] = value;
        }
      }
    }

    result.push({
      id: e.id,
      label: e.name,
      filters,
    });

    if (result.length >= 20) break;
  }

  return result;
}
