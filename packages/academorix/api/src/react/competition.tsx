import type { Id, LadderStatus, SportKey } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type { FixtureQuery } from "../competition";
import { endpointKeys } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Competition hooks. Keys sit under "competition"; writes also refresh the schedule roots
 * ("events", "admin", "coachToday", "family", "development") because fixtures are match
 * events and gala times feed performance tests.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/competition.ts` (`pnpm gen:hooks`);
 * this file keeps the names screens import.
 */

export {
  useAddCompetitionEntryMutation as useAddCompetitionEntry,
  useArchiveCompetitionMutation as useArchiveCompetition,
  useCancelFixtureMutation as useCancelFixture,
  useCompetition,
  useCompetitions,
  useCreateCompetitionMutation as useCreateCompetition,
  useEnterFixtureResultMutation as useEnterFixtureResult,
  useFixture,
  useFixtures,
  useRescheduleFixtureMutation as useRescheduleFixture,
  useWithdrawCompetitionEntryMutation as useWithdrawCompetitionEntry,
} from "../generated/hooks/competition";

export const competitionKeys = {
  list: (q?: object) => endpointKeys.competition.competitions(q),
  detail: (id: string) => endpointKeys.competition.competition(id),
  fixtures: (q?: FixtureQuery) => endpointKeys.competition.fixtures(q),
  fixture: (id: string) => endpointKeys.competition.fixture(id),
  ladders: (q?: object) => ["competition", "ladders", q ?? {}] as const,
  ladder: (id: string) => ["competition", "ladder", id] as const,
};

const SCHEDULE_ROOTS = [
  "competition",
  "events",
  "event",
  "admin",
  "coachToday",
  "family",
  "development",
  "schedule",
];

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useCompetitionWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(SCHEDULE_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

// --- ladders (row 2.34) ---------------------------------------------------------------------------
export const useLadders = (q?: { status?: LadderStatus; sportKey?: SportKey }, enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: competitionKeys.ladders(q), queryFn: () => api.ladders(q), enabled });
};
export const useLadder = (id: Id<"ladder"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: competitionKeys.ladder(id ?? ""),
    queryFn: () => api.ladder(id!),
    enabled: !!id,
  });
};
export const useCreateLadder = () => useCompetitionWrite("createLadder");
export const useUpdateLadder = () => useCompetitionWrite("updateLadder");
export const useArchiveLadder = () => useCompetitionWrite("archiveLadder");
export const useAddLadderPlayer = () => useCompetitionWrite("addLadderPlayer");
export const useRemoveLadderPlayer = () => useCompetitionWrite("removeLadderPlayer");
export const useReorderLadder = () => useCompetitionWrite("reorderLadder");
export const useChallengeLadderPlayer = () => useCompetitionWrite("challengeLadderPlayer");
export const useEnterLadderResult = () => useCompetitionWrite("enterLadderResult");
export const useForfeitLadderChallenge = () => useCompetitionWrite("forfeitLadderChallenge");
export const useWithdrawLadderChallenge = () => useCompetitionWrite("withdrawLadderChallenge");
