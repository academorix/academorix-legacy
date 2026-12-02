import { api } from "encore.dev/api";

import { guard } from "#lib/errors";
import { durableJobInputs, purgeExpiredJobInputs } from "#lib/job-inputs";
import { legacyJobInputs } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2467: marketing's queued jobs keep their input in marketing's database (`job_inputs`, migration
 * 45; `platform/service-kit/job-inputs.ts`), never only in the cache. The old cache keyspace is read once as a
 * fallback for a job queued by the release before.
 */
export const jobInputs = durableJobInputs({ getOrm, legacy: legacyJobInputs });

/** Internal: delete stored job input past its day (the cron job's endpoint). Counts only. */
export const sweepMarketingJobInputs = api(
  { expose: false, method: "POST", path: "/internal/marketing/job-inputs/sweep" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => ({ deleted: await purgeExpiredJobInputs(await getOrm()) })),
);
