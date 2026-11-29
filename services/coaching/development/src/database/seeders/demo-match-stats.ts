import { api } from "encore.dev/api";

import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import { recomputeFixtureStats } from "../../modules/development/listeners/match-stats";

/*
 * Demo world — Match Day's profiles for the fixture whose log the demo seed wrote
 * (competition/demo-match-day.ts; ACA-1919: athlete_match_stats, athlete_season_stats and
 * milestone_awards were left empty). Private; only where the seed policy allows demo data (never
 * production). The same recompute the `development-match-events` subscriber runs, without its
 * realtime flag (the demo academies keep their flags as they are): match rows, season totals and,
 * as full time is in the log, the milestones. It recomputes from the log, so a rerun changes
 * nothing and a milestone is granted once.
 */

export const seedDemoMatchStats = api(
  { expose: false, method: "POST", path: "/internal/development/demo/seed-match-stats" },
  async (req: {
    tenantId: string;
    fixtureId: string;
  }): Promise<{ athletes: number; milestones: number }> => {
    assertDemoSeedAllowed();
    const out = await recomputeFixtureStats({ tenantId: req.tenantId, fixtureId: req.fixtureId });
    return { athletes: out.athletes.length, milestones: out.milestones.length };
  },
);
