import { uiText } from "@/components/platform/notify";
import { isApiError } from "@academorix/api";
import { toast } from "@heroui/react";
import { useCallback, useMemo, useRef } from "react";

import { availableIn, type ModuleId } from "../nav";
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
  /** The module whose API brings the writes ("Available in M2"). */
  module: ModuleId;
}

export interface Resource<T, V extends FormValues = FormValues> {
  noun: string;
  plural: string;
  module: ModuleId;
  query: ResourceQuery<T>;
  /** Rows, keeping the previous set on screen while a new filter loads. */
  rows: readonly T[] | null;
  can: { create: boolean; update: boolean; remove: boolean; bulk: (id: string) => boolean };
  /** "Available in M#" — the tooltip for anything gated. */
  gateHint: string;
  create?: (values: V) => Promise<boolean>;
  update?: (row: T, values: V) => Promise<boolean>;
  remove?: (row: T) => Promise<boolean>;
  bulk: (id: string) => ((rows: readonly T[]) => Promise<boolean>) | undefined;
}

/** A toastable message for any failure; `aborted` means the record changed underneath us. */
export function errorMessage(e: unknown): string {
  if (isApiError(e)) {
    if (e.code === "aborted")
      return uiText(
        "console.error.conflict.body",
        "This record changed while you were working — reload and try again.",
      );
    if (e.code === "permission_denied")
      return uiText("console.error.permission.body", "Your role can't do this.");
    return e.message;
  }
  return uiText("console.error.server.body", "Something went wrong. Try again.");
}

/** Run a write with success / failure toasts. Resolves to whether it succeeded. */
export async function runWithToast(fn: () => Promise<unknown>, success: string): Promise<boolean> {
  try {
    await fn();
    toast.success(success);
    return true;
  } catch (e) {
    toast.danger("Couldn't save", { description: errorMessage(e) });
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
 *   create: (v) => api.createAthlete(v),        // when M2's API lands
 *   bulk: { archive: (rows) => api.archiveAthletes(rows.map((r) => r.id)) },
 * });
 * ```
 * A handler that isn't passed leaves its button disabled with "Available in M2".
 */
export function useResource<T, V extends FormValues = FormValues>(
  opts: ResourceOptions<T, V>,
): Resource<T, V> {
  const { list, create, update, remove, bulk, noun, plural, module } = opts;
  const last = useRef<readonly T[] | null>(null);
  if (list.data) last.current = list.data;
  const rows = list.data ?? last.current;

  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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
      gateHint: availableIn(module),
      can: {
        create: Boolean(create),
        update: Boolean(update),
        remove: Boolean(remove),
        bulk: (id: string) => Boolean(bulk?.[id]),
      },
      create: create ? (v: V) => runWithToast(() => create(v), `${cap(noun)} added`) : undefined,
      update: update
        ? (row: T, v: V) => runWithToast(() => update(row, v), `${cap(noun)} saved`)
        : undefined,
      remove: remove
        ? (row: T) => runWithToast(() => remove(row), `${cap(noun)} archived`)
        : undefined,
      bulk: wrappedBulk,
    }),
    [noun, plural, module, list, rows, create, update, remove, bulk, wrappedBulk],
  );
}
