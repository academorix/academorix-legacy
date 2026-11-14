import type { OverviewPeriod } from "../contracts/overview";
import { useOversightRead } from "./hooks";

/** The command centre's figures. Asked again every minute: the live counters tick every five. */
export const useWall = (query: { scope?: string } = {}) =>
  useOversightRead("overview", "getWall", query, { keepPrevious: true, refetchInterval: 60_000 });

export const useOverview = (query: { period?: OverviewPeriod; scope?: string } = {}) =>
  useOversightRead("overview", "getOverview", query, { keepPrevious: true });
