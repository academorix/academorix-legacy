import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";

import { guard } from "../../lib/errors";
import {
  athletesOwingFacts,
  lapseMirroredConsents,
  publishAthleteUpdated,
  tenantsOwingFacts,
} from "./core";

/*
 * The safety net of `athlete-updated`. Writers raise `athletes.facts_seq` in their own
 * transaction and publish after commit; the publish clears the owed marker
 * (`facts_published_seq`). If the process died, or a step before the publish threw, the marker
 * stays: this sweep republishes those athletes (the snapshot is read afresh, so one publish
 * covers every change since), which is what keeps a photo-consent withdrawal from being lost.
 *
 * First it turns off mirrored consents whose grace ended (ACA-1883: an unversioned or migrated
 * staff photo yes stops counting on its own), which marks those athletes owed, so the same run
 * republishes them with `photoConsent` false.
 */

const BATCH = 200;
const MAX_PAGES = 25;

/** Internal: republish every athlete whose snapshot is owed (the cron job's endpoint). */
export const sweepOwedFacts = api(
  { expose: false, method: "POST", path: "/internal/people/facts-sweep" },
  async (): Promise<{ republished: number; failed: number }> =>
    guard(async () => {
      let republished = 0;
      let failed = 0;
      try {
        await lapseMirroredConsents(BATCH * 5);
      } catch (e) {
        // The owed pass still runs; the next run tries the lapse again.
        error("mirrored consent lapse failed", {
          errorClass: e instanceof Error ? e.constructor.name : typeof e,
        });
      }
      for (const tenantId of await tenantsOwingFacts(BATCH)) {
        // A row that keeps failing is skipped for the rest of this run, so it can't starve the
        // others (the next run tries it again). Pages until nothing but failures is left.
        const skip: string[] = [];
        for (let page = 0; page < MAX_PAGES; page++) {
          const batch = await athletesOwingFacts(tenantId, BATCH, skip);
          if (batch.length === 0) break;
          for (const athleteId of batch) {
            try {
              await publishAthleteUpdated(tenantId, athleteId);
              republished++;
            } catch (e) {
              failed++;
              skip.push(athleteId);
              // Ids and the error class only: never a name, a consent value or a message.
              error("athlete facts republish failed", {
                athleteId,
                errorClass: e instanceof Error ? e.constructor.name : typeof e,
              });
            }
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
