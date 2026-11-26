import { errorSentence, notify } from "@/components/platform/notify";
import { rememberFieldErrors } from "@/components/platform/errors";
import { useCallback, useMemo, useState } from "react";

import type { ModuleId } from "../nav";
import type { FormValues } from "./types";

/** The subset of a TanStack Query result the kit reads. */
export interface ResourceQuery<T> {
  data: readonly T[] | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  isFetching?: boolean;
  refetch: () => unknown;
}

export interface ResourceHandlers<T, V extends FormValues> {
  list: ResourceQuery<T>;
  /** Each write handler arrives with its module's API; until then the UI gates it. */
  create?: (values: V) => Promise<unknown>;
  update?: (row: T, values: V) => Promise<unknown>;
  remove?: (row: T) => Promise<unknown>;
  bulk?: Readonly<Record<string, (rows: readonly T[]) => Promise<unknown>>>;
}

export interface ResourceOptions<T, V extends FormValues> extends ResourceHandlers<T, V> {
  /** "athlete" / "athletes" — used in toasts and labels. */
  noun: string;
  plural: string;
  /** ignored; kept so existing callers compile */
  module?: ModuleId;
}

export interface Resource<T, V extends FormValues = FormValues> {
  noun: string;
  plural: string;
  /** ignored; kept so existing callers compile */
  module?: ModuleId;
  query: ResourceQuery<T>;
  /** Rows, keeping the previous set on screen while a new filter loads. */
  rows: readonly T[] | null;
  can: { create: boolean; update: boolean; remove: boolean; bulk: (id: string) => boolean };
  create?: (values: V) => Promise<boolean>;
  update?: (row: T, values: V) => Promise<boolean>;
  remove?: (row: T) => Promise<boolean>;
  bulk: (id: string) => ((rows: readonly T[]) => Promise<boolean>) | undefined;
}

/** A toastable message for any failure (translated; `aborted` means the record changed underneath us). */
export const errorMessage = errorSentence;

/**
 * Run a write with success / failure toasts. Resolves to whether it succeeded; a failure's
 * field-level problems are kept for the form that submitted (`takeFieldErrors`).
 */
export async function runWithToast(fn: () => Promise<unknown>, success: string): Promise<boolean> {
  try {
    await fn();
    notify.success(success);
    return true;
  } catch (e) {
    rememberFieldErrors(e);
    notify.apiError(e);
    return false;
  }
}

/**
 * Wraps a resource's list query and optional write handlers for the CRUD kit.
 *
 * ```ts
 * const athletes = useResource({
 *   noun: "athlete", plural: "athletes", module: "M2",
 *   list: useAdminAthletes(query),
 *   create: (v) => api.createAthlete(v),
 *   bulk: { archive: (rows) => api.archiveAthletes(rows.map((r) => r.id)) },
 * });
 * ```
 * A handler that is not passed leaves `can.create` / `can.update` / `can.remove` false
 * and the page hides the control.
 */
export function useResource<T, V extends FormValues = FormValues>(
  opts: ResourceOptions<T, V>,
): Resource<T, V> {
  const { list, create, update, remove, bulk, noun, plural, module } = opts;
  // The last rows stay on screen while a new page or filter loads (kept in state, not a ref).
  const [lastRows, setLastRows] = useState<readonly T[] | null>(null);
  if (list.data && list.data !== lastRows) setLastRows(list.data);
  const rows = list.data ?? lastRows;

  const wrappedBulk = useCallback(
    (id: string) => {
      const fn = bulk?.[id];
      if (!fn) return undefined;
      return (sel: readonly T[]) =>
        runWithToast(() => fn(sel), `${sel.length} ${sel.length === 1 ? noun : plural} updated`);
    },
    [bulk, noun, plural],
  );

  return useMemo(
    () => ({
      noun,
      plural,
      module,
      query: list,
      rows,
      can: {
        create: Boolean(create),
        update: Boolean(update),
        remove: Boolean(remove),
        bulk: (id: string) => Boolean(bulk?.[id]),
      },
      create: create
        ? (v: V) => runWithToast(() => create(v), `${capitalise(noun)} added`)
        : undefined,
      update: update
        ? (row: T, v: V) => runWithToast(() => update(row, v), `${capitalise(noun)} saved`)
        : undefined,
      remove: remove
        ? (row: T) => runWithToast(() => remove(row), `${capitalise(noun)} archived`)
        : undefined,
      bulk: wrappedBulk,
    }),
    [noun, plural, module, list, rows, create, update, remove, bulk, wrappedBulk],
  );
}

/** "athlete" -> "Athlete", for the toast after a write. */
function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
