import type { EntityKind, EntityRef } from "@academorix/oversight-api";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

import { routeToSurface } from "./surface-selection.function.ts";

/*
 * Entity drawers live in the address, one `drawer=` per level of the stack:
 * `?drawer=office:off_a&drawer=academy:aca_elite`. So a shared link opens the whole stack, a
 * reload keeps it, and Back closes the top. Up to three stack; a fourth replaces the top.
 */

export const DRAWER_PARAM = "drawer";
export const MAX_DRAWERS = 3;

const KINDS: readonly EntityKind[] = [
  "academy",
  "area",
  "office",
  "alert",
  "inspection",
  "case",
  "request",
  "requirement",
];

export function parseDrawers(values: readonly string[]): EntityRef[] {
  return values
    .map((part) => {
      const at = part.indexOf(":");
      const kind = part.slice(0, at) as EntityKind;
      const id = part.slice(at + 1);
      return at > 0 && id && KINDS.includes(kind) ? { kind, id } : null;
    })
    .filter((ref): ref is EntityRef => ref !== null)
    .slice(0, MAX_DRAWERS);
}

export const formatDrawers = (refs: readonly EntityRef[]) => refs.map((r) => `${r.kind}:${r.id}`);

/** What opening `ref` does to the stack: on top, or in place of the top when the stack is full. */
export function pushDrawer(stack: readonly EntityRef[], ref: EntityRef): EntityRef[] {
  const top = stack[stack.length - 1];
  if (top && top.kind === ref.kind && top.id === ref.id) return [...stack];
  // Opening something already below the top goes back to it rather than stacking it twice.
  const below = stack.findIndex((r) => r.kind === ref.kind && r.id === ref.id);
  if (below >= 0) return stack.slice(0, below + 1);
  return stack.length >= MAX_DRAWERS ? [...stack.slice(0, -1), ref] : [...stack, ref];
}

/**
 * The list a record drawer steps through (apps/academorix/docs/src/internal/standards/ui.md "Record drawers: previous and
 * next"): the key the list's table publishes its order under, by kind of record.
 */
export const RECORD_LISTS = {
  academy: "academies",
  alert: "alerts",
  case: "cases",
  request: "requests",
  inspection: "inspections",
} as const satisfies Partial<Record<EntityKind, string>>;

/** The stack with the drawer at `depth` showing `ref` instead, and nothing above it. */
export function replaceDrawer(
  stack: readonly EntityRef[],
  depth: number,
  ref: EntityRef,
): EntityRef[] {
  return depth < 0 || depth >= stack.length ? [...stack] : [...stack.slice(0, depth), ref];
}

export function useDrawers() {
  const [params, setParams] = useSearchParams();
  const raw = params.getAll(DRAWER_PARAM).join("\n");
  const stack = useMemo(() => parseDrawers(raw ? raw.split("\n") : []), [raw]);

  const write = useCallback(
    (next: readonly EntityRef[], replace = false) =>
      setParams(
        (prev) => {
          const out = new URLSearchParams(prev);
          out.delete(DRAWER_PARAM);
          for (const value of formatDrawers(next)) out.append(DRAWER_PARAM, value);
          return out;
        },
        { replace },
      ),
    [setParams],
  );

  return {
    stack,
    // A work surface on screen (the map) takes its own records into its aside (W7).
    open: useCallback(
      (ref: EntityRef) => {
        if (!routeToSurface(ref)) write(pushDrawer(stack, ref));
      },
      [write, stack],
    ),
    /**
     * Shows another record in the drawer at `depth` (previous / next): the same entry of the
     * history, so Back still closes the drawer.
     */
    replaceAt: useCallback(
      (depth: number, ref: EntityRef) => write(replaceDrawer(stack, depth, ref), true),
      [write, stack],
    ),
    /** Closes the drawer at `depth` and everything above it. */
    closeFrom: useCallback((depth: number) => write(stack.slice(0, depth)), [write, stack]),
  };
}

/*
 * Route drawers (apps/academorix/docs/src/internal/standards/ui.md "Create and edit open as route drawers"): a form that
 * creates or changes a record is named in the address, `?sheet=plan-inspection&academy=aca_x`,
 * so Back closes it and a reload opens it again. One at a time, and never over an entity drawer.
 */

export const SHEET_PARAM = "sheet";
export const SHEET_ACADEMY_PARAM = "academy";
/** The record a sheet works on when it is not an academy: an overdue triage, say. */
export const SHEET_REF_PARAM = "ref";
export const ROUTE_SHEETS = [
  "plan-inspection",
  "issue-step",
  "change-standard",
  "record-appeal",
  "open-case",
  "start-registration",
  // Over an application (`?sheet=decide-application&ref=<applicationId>`).
  "decide-application",
  // The academy files its appeal from the portal (`?sheet=portal-appeal&ref=<caseId>`).
  "portal-appeal",
  "request-information",
  "alert-rules",
  "standard-versions",
  "report-schedule",
  "lead-contact",
  // One approval over the inbox (`?sheet=approval&ref=<approvalId>`).
  "approval",
] as const;
export type RouteSheetName = (typeof ROUTE_SHEETS)[number];
export type RouteSheet = { name: RouteSheetName; academyId: string | null; ref: string | null };

export function parseSheet(params: URLSearchParams): RouteSheet | null {
  const name = ROUTE_SHEETS.find((n) => n === params.get(SHEET_PARAM));
  // One modal layer takes input at a time: an entity drawer in the address goes first.
  if (!name || parseDrawers(params.getAll(DRAWER_PARAM)).length > 0) return null;
  return {
    name,
    academyId: params.get(SHEET_ACADEMY_PARAM) || null,
    ref: params.get(SHEET_REF_PARAM) || null,
  };
}

export function withSheet(
  params: URLSearchParams,
  name: RouteSheetName,
  academyId?: string | null,
  ref?: string | null,
): URLSearchParams {
  const out = withoutSheet(params);
  out.set(SHEET_PARAM, name);
  if (academyId) out.set(SHEET_ACADEMY_PARAM, academyId);
  if (ref) out.set(SHEET_REF_PARAM, ref);
  return out;
}

export function withoutSheet(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(params);
  out.delete(SHEET_PARAM);
  out.delete(SHEET_ACADEMY_PARAM);
  out.delete(SHEET_REF_PARAM);
  return out;
}

export function useRouteSheet() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const key = params.toString();
  const sheet = useMemo(() => parseSheet(new URLSearchParams(key)), [key]);
  // Opened from this page: closing is the way back, so Back never opens the form again.
  const openedHere = (location.state as { sheet?: boolean } | null)?.sheet === true;

  return {
    sheet,
    open: useCallback(
      (name: RouteSheetName, academyId?: string | null, ref?: string | null) =>
        setParams((prev) => withSheet(prev, name, academyId, ref), { state: { sheet: true } }),
      [setParams],
    ),
    /** Swaps the sheet for another in place (a queue of sheets): Back still closes the whole run. */
    replace: useCallback(
      (name: RouteSheetName, academyId?: string | null) =>
        setParams((prev) => withSheet(prev, name, academyId), {
          replace: true,
          state: { sheet: openedHere },
        }),
      [setParams, openedHere],
    ),
    close: useCallback(() => {
      if (openedHere) void navigate(-1);
      else setParams((prev) => withoutSheet(prev), { replace: true });
    }, [openedHere, navigate, setParams]),
  };
}
