import { endpointKeys } from "../generated/query-keys";

/*
 * Rosters (Teams › Rosters). Writes also refresh teams and athletes ("team", "data").
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/rosters.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. `useAdminRosters({ seasonId })` reads one season; without
 * it, the active one.
 */

export {
  useAddToRosterMutation as useAddToRoster,
  useAdminRosters,
  useRemoveFromRosterMutation as useRemoveFromRoster,
  useUpdateRosterEntryMutation as useUpdateRosterEntry,
} from "../generated/hooks/rosters";

export const rosterKeys = {
  board: (seasonId: string | null) =>
    endpointKeys.rosters.adminRosters(seasonId ? { seasonId } : {}),
};
