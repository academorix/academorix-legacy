import type { FixtureQuery } from "../academy/competition";
import { endpointKeys } from "../generated/query-keys";

/*
 * Competition hooks. Keys sit under "competition"; writes also refresh the schedule roots
 * ("events", "event", "admin", "coachToday", "family", "development", "schedule") because
 * fixtures are match events and gala times feed performance tests.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/competition.ts` (`pnpm academorix gen hooks`),
 * ladders (row 2.34) included; this file keeps the names screens import.
 */

export {
  useAddCompetitionEntryMutation as useAddCompetitionEntry,
  useAddLadderPlayerMutation as useAddLadderPlayer,
  useArchiveCompetitionMutation as useArchiveCompetition,
  useArchiveLadderMutation as useArchiveLadder,
  useCancelFixtureMutation as useCancelFixture,
  useChallengeLadderPlayerMutation as useChallengeLadderPlayer,
  useCompetition,
  useCompetitions,
  useCreateCompetitionMutation as useCreateCompetition,
  useCreateLadderMutation as useCreateLadder,
  useEnterFixtureResultMutation as useEnterFixtureResult,
  useEnterLadderResultMutation as useEnterLadderResult,
  useFixture,
  useFixtures,
  useForfeitLadderChallengeMutation as useForfeitLadderChallenge,
  useLadder,
  useLadders,
  useRemoveLadderPlayerMutation as useRemoveLadderPlayer,
  useReorderLadderMutation as useReorderLadder,
  useRescheduleFixtureMutation as useRescheduleFixture,
  useUpdateLadderMutation as useUpdateLadder,
  useWithdrawCompetitionEntryMutation as useWithdrawCompetitionEntry,
  useWithdrawLadderChallengeMutation as useWithdrawLadderChallenge,
} from "../generated/hooks/competition";

export const competitionKeys = {
  list: (q?: object) => endpointKeys.competition.competitions(q),
  detail: (id: string) => endpointKeys.competition.competition(id),
  fixtures: (q?: FixtureQuery) => endpointKeys.competition.fixtures(q),
  fixture: (id: string) => endpointKeys.competition.fixture(id),
  ladders: (q?: object) => endpointKeys.competition.ladders(q),
  ladder: (id: string) => endpointKeys.competition.ladder(id),
};
