import type {
  AdminOverview,
  AdminSports,
  AdminStructure,
  AdminSeasonList,
  RolloverPreview,
} from "@academorix/api";
import type { Id } from "@academorix/domain";
import {
  useCustom,
  useList,
  useOne,
  type BaseRecord,
  type CrudFilter,
  type HttpError,
} from "@refinedev/core";

import type { SeasonDetailRecord, SeasonRecord, SportRecord } from "./records";

/*
 * Typed Refine reads for console pages. They return the small query shape the views
 * already render (`data`, `isError`, `error`, `refetch`, `isFetching`) so a page reads
 * through Refine's data provider without reshaping its UI. Query errors render in place
 * (ErrorNote), so Refine's error toast is off for reads.
 */

export interface QueryView<T> {
  data: T | undefined;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

const view = <T>(
  q: {
    isPending: boolean;
    isFetching: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
  },
  data: T | undefined,
): QueryView<T> => ({
  data,
  isPending: q.isPending,
  isFetching: q.isFetching,
  isError: q.isError,
  error: q.error,
  refetch: q.refetch,
});

/** A whole list (no paging — the console tables page client-side). */
export function useConsoleList<T extends BaseRecord>(
  resource: string,
  filters: CrudFilter[] = [],
  /** `false` for a caller the server would refuse (no request is made). */
  enabled = true,
) {
  const { query, result } = useList<T, HttpError>({
    resource,
    filters,
    pagination: { mode: "off" },
    errorNotification: false,
    queryOptions: { enabled },
  });
  return {
    ...view<T[]>(query, query.data ? result.data : undefined),
    extra: result as Record<string, unknown>,
  };
}

/** `enabled: false` for a caller without `structure.view` — the server would answer 403. */
export function useStructure(enabled = true): QueryView<AdminStructure> {
  const { query, result } = useCustom<AdminStructure & BaseRecord>({
    url: "admin/structure",
    method: "get",
    errorNotification: false,
    queryOptions: { enabled },
  });
  return view(query, query.data ? (result.data as AdminStructure) : undefined);
}

export function useOverview(): QueryView<AdminOverview> {
  const { query, result } = useCustom<AdminOverview & BaseRecord>({
    url: "admin/overview",
    method: "get",
    errorNotification: false,
  });
  return view(query, query.data ? (result.data as AdminOverview) : undefined);
}

export function useSeasonList(): QueryView<AdminSeasonList> {
  const list = useConsoleList<SeasonRecord>("seasons");
  const extra = list.extra as Partial<AdminSeasonList>;
  return {
    ...list,
    data: list.data
      ? {
          seasons: list.data,
          organizations: extra.organizations ?? [],
          canManage: Boolean(extra.canManage),
        }
      : undefined,
  };
}

export function useSeasonDetail(id: string | undefined): QueryView<SeasonDetailRecord> {
  const { query, result } = useOne<SeasonDetailRecord, HttpError>({
    resource: "seasons",
    id: id ?? "",
    queryOptions: { enabled: Boolean(id) },
    errorNotification: false,
  });
  return view(query, result);
}

export function useSportList(): QueryView<AdminSports> {
  const list = useConsoleList<SportRecord>("sports");
  return {
    ...list,
    data: list.data ? { sports: list.data, canManage: Boolean(list.extra.canManage) } : undefined,
  };
}

export function useRolloverPreview(
  q: { fromSeasonId: Id<"season">; toSeasonId: Id<"season"> } | null,
): QueryView<RolloverPreview> {
  const { query, result } = useCustom<RolloverPreview & BaseRecord>({
    url: "admin/rollover-preview",
    method: "get",
    config: { query: q ?? undefined },
    queryOptions: { enabled: q !== null },
    errorNotification: false,
  });
  return view(query, query.data ? (result.data as RolloverPreview) : undefined);
}
