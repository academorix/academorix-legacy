import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";

import { guard } from "../../../../../../lib/errors";
import { durableJobInputs, purgeExpiredJobInputs } from "../../../../../../lib/job-inputs";
import { legacyJobInputs } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2467: commerce's queued jobs keep their input in commerce's database (`job_inputs`, migration
 * 48; `lib/job-inputs.ts`), never only in the cache. The old cache keyspace is read once as a
 * fallback for a job queued by the release before.
 */
export const jobInputs = durableJobInputs({ getOrm, legacy: legacyJobInputs });

/** Internal: delete stored job input past its day (the cron job's endpoint). Counts only. */
export const sweepCommerceJobInputs = api(
  { expose: false, method: "POST", path: "/internal/commerce/job-inputs/sweep" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => ({ deleted: await purgeExpiredJobInputs(await getOrm()) })),
);

export const _jobInputsSweep = new CronJob("commerce-job-inputs-sweep", {
  title: "Delete queued-job input (may hold personal data) a day after its last use",
  every: "1h",
  endpoint: sweepCommerceJobInputs,
});
