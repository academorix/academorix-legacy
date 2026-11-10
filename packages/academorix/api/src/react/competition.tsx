import type { FixtureQuery } from "../competition";
import { endpointKeys } from "../generated/query-keys";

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
};
