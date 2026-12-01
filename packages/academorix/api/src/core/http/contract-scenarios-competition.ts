import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for the competition lane: competitions, fixtures, and the coach's load
 * reports. Spread into `SCENARIOS` (contract-scenarios.ts); recorded by `smoke:http --record`
 * (after `/dev/seed-competition`), replayed by `contract.test.ts`. Reads only — ids come from
 * earlier reads; results and rescheduling are exercised by services/academorix/coaching/competitions's own tests.
 */

const DAY = 86_400_000;

export const COMPETITION_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-competition",
    persona: "owner",
    async run(api) {
      await api.me();
      const competitions = await api.competitions();
      const detail = await api.competition(competitions[0]!.id);
      const fixtures = await api.fixtures({ competitionId: competitions[0]!.id });
      return {
        competitions,
        competition: detail,
        fixtures,
        fixture: await api.fixture(fixtures[0]!.id),
      };
    },
  },
  {
    name: "coach-load",
    persona: "coach",
    async run(api, clock) {
      await api.me();
      const athletes = await api.adminAthletes({});
      const teamId = athletes[0]!.teams[0]!.id;
      const events = await api.events({
        view: "coach",
        from: new Date(clock.now - 7 * DAY).toISOString(),
        to: new Date(clock.now + 14 * DAY).toISOString(),
      });
      return {
        teamLoad: await api.teamLoad({ teamId, weeks: 4 }),
        eventLoad: await api.eventLoad(events[0]!.event.id),
      };
    },
  },
];
