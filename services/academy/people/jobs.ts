import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { people } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { runQueuedJob } from "../../lib/queued-jobs";
import { jobs } from "./job-ports";
import { runAthleteImportJob } from "./athletes";
import { jobInputs } from "./cache";
import { peopleJobRequested } from "./events";
import { runGuardianImportJob } from "./guardians-import";

/*
 * people's background worker (row 20.14; `lib/queued-jobs.ts`). A large athlete or guardian
 * import answers at once with a job; the subscription below runs it by calling
 * `runPeopleJob` as the member who started it, so the import's permission checks, tenant
 * filters and audit are exactly those of a direct request.
 */

/** Run one queued job as its starter. Internal: only people's own worker calls it. */
export const runPeopleJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/jobs/run" },
  async (req: { jobId: string }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        handlers: {
          importAthletes: (body, progress) => runAthleteImportJob(a, JSON.parse(body), progress),
          importGuardians: (body, progress) => runGuardianImportJob(a, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(peopleJobRequested, "people-jobs", {
  handler: async (msg) => {
    await people.runPeopleJob({ jobId: msg.jobId }, { authData: msg.actor });
  },
  // A long import outlives any deadline; it is never retried blindly. A redelivery finds the
  // input claimed and returns; a lost worker shows as a failed (stale) job the member retries.
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
