import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for development (tests, pathways, scouting, awards, the player card's
 * extras) and Coach Studio. Spread into `SCENARIOS` (contract-scenarios.ts); recorded by
 * `smoke:http --record`, replayed by `contract.test.ts`. Reads only, ids from earlier reads.
 * The dev seed adds an award template; Studio's drill templates ship with the service.
 */

export const DEVELOP_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-development",
    persona: "owner",
    async run(api) {
      await api.me();
      const sessions = await api.testSessions();
      const pathways = await api.pathways();
      const athletes = await api.adminAthletes({});
      const athleteId = athletes[0]?.athlete.id;
      return {
        testSessions: sessions,
        ...(sessions[0] ? { testSession: await api.testSession(sessions[0].id) } : {}),
        normTable: await api.normTable("sprint_20m"),
        pbSuggestions: await api.pbSuggestions(),
        pathways,
        ...(pathways[0] ? { pathwayBoard: await api.pathwayBoard(pathways[0].id) } : {}),
        scoutingOverview: await api.scoutingOverview(),
        awardTemplates: await api.awardTemplates(),
        awards: await api.awards(),
        playerCardSettings: await api.playerCardSettings(),
        ...(athleteId ? { playerCardExtras: await api.playerCardExtras(athleteId) } : {}),
      };
    },
  },
  {
    name: "coach-development",
    persona: "coach",
    async run(api) {
      await api.me();
      const teams = await api.studioTeams();
      const teamId = teams[0]?.id;
      return {
        studioTeams: teams,
        ...(teamId
          ? {
              testBattery: await api.testBattery(teamId),
              teamTestBoard: await api.teamTestBoard(teamId),
            }
          : {}),
      };
    },
  },
  {
    name: "coach-studio",
    persona: "coach",
    async run(api) {
      await api.me();
      const teams = await api.studioTeams();
      const teamId = teams[0]?.id;
      const boards = await api.studioBoards();
      const plans = await api.studioPlans();
      const lineups = await api.studioLineups();
      return {
        studioTeams: teams,
        ...(teamId ? { studioSquad: await api.studioSquad({ teamId }) } : {}),
        studioBoards: boards,
        ...(boards[0] ? { studioBoard: await api.studioBoard(boards[0].id) } : {}),
        studioDrills: await api.studioDrills(),
        studioPlans: plans,
        ...(plans[0] ? { studioPlan: await api.studioPlan(plans[0].id) } : {}),
        studioLineups: lineups,
        ...(lineups[0] ? { studioLineup: await api.studioLineup(lineups[0].id) } : {}),
      };
    },
  },
];
