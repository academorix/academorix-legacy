import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";

import { guard } from "../../lib/errors";
import { athletesOwingFacts, publishAthleteUpdated, tenantsOwingFacts } from "./core";

/*
 * The safety net of `athlete-updated`. Writers raise `athletes.facts_seq` in their own
 * transaction and publish after commit; the publish clears the owed marker
 * (`facts_published_seq`). If the process died, or a step before the publish threw, the marker
 * stays: this sweep republishes those athletes (the snapshot is read afresh, so one publish
 * covers every change since), which is what keeps a photo-consent withdrawal from being lost.
 */

const BATCH = 200;

/** Internal: republish every athlete whose snapshot is owed (the cron job's endpoint). */
export const sweepOwedFacts = api(
  { expose: false, method: "POST", path: "/internal/people/facts-sweep" },
  async (): Promise<{ republished: number; failed: number }> =>
    guard(async () => {
      let republished = 0;
      let failed = 0;
      for (const tenantId of await tenantsOwingFacts(BATCH)) {
        for (const athleteId of await athletesOwingFacts(tenantId, BATCH)) {
          try {
            await publishAthleteUpdated(tenantId, athleteId);
            republished++;
          } catch (e) {
            failed++;
            error("athlete facts republish failed", {
              athleteId,
              reason: e instanceof Error ? e.message : String(e),
            });
          }
        }
      }
      return { republished, failed };
    }),
);

export const _factsSweep = new CronJob("people-facts-sweep", {
  title:
    "Republish athlete snapshots (photo consent, name, status) that were committed but not published",
  every: "2m",
  endpoint: sweepOwedFacts,
});
