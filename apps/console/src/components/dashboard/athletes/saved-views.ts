import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useCallback, useState } from "react";

import { ALL } from "../filters";

/*
 * Athletes list filters + saved views. Built-in views are coded; your own views are a
 * per-browser convenience (localStorage) — nothing is shared or sent to the server.
 */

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

const KEY = "academorix.athletes.views";

function read(): SavedView[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedView[]) : [];
    return Array.isArray(list)
      ? list
          .filter((v) => v && typeof v.id === "string" && typeof v.name === "string")
          .map((v) => ({ ...v, filters: { ...NO_FILTERS, ...v.filters }, builtIn: false }))
      : [];
  } catch {
    return [];
  }
}

function write(list: readonly SavedView[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: views last for this visit only */
  }
}

export const sameFilters = (a: AthleteFilters, b: AthleteFilters) =>
  (Object.keys(NO_FILTERS) as (keyof AthleteFilters)[]).every((k) => a[k] === b[k]);

/** Your saved views (built-ins are separate and fixed). */
export function useSavedViews() {
  const [views, setViews] = useState<SavedView[]>(read);
  const save = useCallback((name: string, filters: AthleteFilters): SavedView => {
    const view: SavedView = { id: `v${Date.now().toString(36)}`, name: name.trim(), filters };
    setViews((vs) => {
      const next = [...vs.filter((v) => v.name !== view.name), view];
      write(next);
      return next;
    });
    return view;
  }, []);
  const remove = useCallback((id: string) => {
    setViews((vs) => {
      const next = vs.filter((v) => v.id !== id);
      write(next);
      return next;
    });
  }, []);
  return { views, save, remove };
}
