import type { Scenario } from "./contract-scenarios";

/*
 * Contract scenarios for Teams › Trials (people's `/people/trials`). Spread into `SCENARIOS`
 * (contract-scenarios.ts); recorded by `smoke:http --record`, replayed by `contract.test.ts`.
 * Reads only: the owner's board (guardian contact, invite / schedule allowed) and a coach's
 * (his teams only, `guardian: null`). The dev seed schedules one upcoming trial per active team.
 */

export const TRIALS_SCENARIOS: readonly Scenario[] = [
  {
    name: "owner-trials",
    persona: "owner",
    async run(api) {
      await api.me();
      return { trialBoard: await api.trialBoard() };
    },
  },
  {
    name: "coach-trials",
    persona: "coach",
    async run(api) {
      await api.me();
      return { trialBoard: await api.trialBoard() };
    },
  },
];
