import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for wearables (Footbar). Spread into `SCENARIOS` (contract-scenarios.ts);
 * recorded by `smoke:http --record`, replayed by `contract.test.ts`. Reads only, ids from earlier
 * reads. Nothing here reaches Footbar: the reads are served from wearables' own tables (a local
 * `encore run` has no FOOTBAR_CLIENT_ID, so the service runs in its sandbox mode).
 *
 * Deliberately absent: connect / confirm / disconnect and the paid EPTS quote / fetch (writes),
 * and the Academorix ID links (person-registry is gated off until the data-residency decision,
 * so it isn't switched on and has nothing to record).
 */

export const WEARABLES_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-footbar",
    persona: "owner",
    async run(api) {
      await api.me();
      const athletes = await api.adminAthletes({});
      const athleteId = athletes[0]!.athlete.id;
      return {
        footbarIntegration: await api.footbarIntegration(),
        footbarStatus: await api.footbarStatus(athleteId),
        wearableSessions: await api.wearableSessions({ athleteId }),
      };
    },
  },
  {
    name: "coach-footbar",
    persona: "coach",
    async run(api) {
      await api.me();
      const athletes = await api.adminAthletes({});
      const teamId = athletes[0]!.teams[0]!.id;
      return {
        wearableSessions: await api.wearableSessions({ teamId }),
        footbarStatus: await api.footbarStatus(athletes[0]!.athlete.id),
      };
    },
  },
];
