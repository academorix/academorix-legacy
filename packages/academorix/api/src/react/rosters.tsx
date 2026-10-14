import type { Id } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Rosters (Teams › Rosters). Writes also refresh teams and athletes ("admin", "data"). */

export const rosterKeys = {
  board: (seasonId: string | null) => ["rosters", "board", seasonId ?? "active"] as const,
};

export const useAdminRosters = (seasonId?: Id<"season"> | null) => {
  const api = useApi();
  return useQuery({
    queryKey: rosterKeys.board(seasonId ?? null),
    queryFn: () => api.adminRosters(seasonId ? { seasonId } : undefined),
  });
};
export const useAddToRoster = () => usePageWrite("addToRoster", ["rosters", "data", "team"]);
export const useRemoveFromRoster = () =>
  usePageWrite("removeFromRoster", ["rosters", "data", "team"]);
export const useUpdateRosterEntry = () =>
  usePageWrite("updateRosterEntry", ["rosters", "data", "team"]);
