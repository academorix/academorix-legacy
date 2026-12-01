import { useQuery } from "@tanstack/react-query";

import {
  useMatchEventLog as useGeneratedMatchEventLog,
  useMatchLive as useGeneratedMatchLive,
  useMatchReports as useGeneratedMatchReports,
} from "../generated/hooks/match";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Match Day hooks (plan ai-full-scope §16). Reads are keyed by resource (`matchLog`, `matchLive`,
 * `matchReports`) and refresh from the live feed's `match` notices (live.tsx). Every endpoint
 * answers not_found while its flag is off: treat that as "not available here" and hide the entry.
 * The coach's offline queue (ids only) lives in the app (`@academorix/domain` offline-queue.ts);
 * `useSyncMatchEvents` sends a batch and the answer's `accepted` ids leave the queue.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/match.ts` (`pnpm academorix gen hooks`). The three
 * reads keep their old signatures (a loose fixture id that may be null) behind a one-line wrapper;
 * the writes refresh `matchLog`, `matchLive` and `competition` (reports: `matchReports`).
 */

export {
  useApproveMatchReportMutation as useApproveMatchReport,
  useConfirmFullTimeMutation as useConfirmFullTime,
  useDiscardMatchReportMutation as useDiscardMatchReport,
  useGenerateMatchReportsMutation as useGenerateMatchReports,
  useSyncMatchEventsMutation as useSyncMatchEvents,
  useVoidMatchEventMutation as useVoidMatchEvent,
} from "../generated/hooks/match";

/** The fixture's match log (the team's staff and scorers). */
export const useMatchEventLog = (fixtureId: string | null, enabled = true) =>
  useGeneratedMatchEventLog(fixtureId, enabled);

/** The role-shaped live view (staff full; families score, minute, own child; medical injuries). */
export const useMatchLive = (fixtureId: string | null, enabled = true) =>
  useGeneratedMatchLive(fixtureId, enabled);

/** Staff: a fixture's drafts, or (no fixture) the approval queue; families: approved reports. */
export const useMatchReports = (fixtureId: string | null, enabled = true) =>
  useGeneratedMatchReports(fixtureId ? { fixtureId } : {}, enabled);

// --- live scoreboard links (L-C1, ACA-1452; `match.scoreboardLink`) ---------------------------

export const scoreboardKeys = {
  links: (fixtureId: string) => ["scoreboardLinks", fixtureId] as const,
};

/** The match's live links for the team's staff (not_found while the flag is off: hide the entry). */
export const useScoreboardLinks = (fixtureId: string | null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: scoreboardKeys.links(fixtureId ?? ""),
    queryFn: () => api.scoreboardLinks(fixtureId ?? ""),
    enabled: enabled && Boolean(fixtureId),
    retry: false,
  });
};

/** Make a link (a coach or scorer); the raw token comes back once and is never kept in the cache. */
export const useCreateScoreboardLink = () =>
  useIdempotentWrite("createScoreboardLink", { roots: ["scoreboardLinks"], gcTime: 0 });

/** Stop a link at once. */
export const useRevokeScoreboardLink = () =>
  useIdempotentWrite("revokeScoreboardLink", { roots: ["scoreboardLinks"] });
