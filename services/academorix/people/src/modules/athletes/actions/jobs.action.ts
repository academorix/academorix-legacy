import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { people } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { backgroundJobResume } from "../../../../../../platform/notifications/src/infra/topics";
import { resumeQueuedJob, runQueuedJob } from "#lib/queued-jobs";
import { readStoredAuthData } from "#lib/stored-auth-data";
import { jobs } from "../functions/job-ports.function";
import { runAthleteImportJob } from "./athletes.action";
import { jobInputs } from "./job-inputs.action";
import { peopleJobRequested } from "../../../infra/topics";
import { runGuardianImportJob } from "../../guardians/actions/guardians-import.action";

/*
 * people's background worker (row 20.14; `platform/service-kit/queued-jobs.ts`). A large athlete or guardian
 * import answers at once with a job; the subscription below runs it by calling
 * `runPeopleJob` as the member who started it, so the import's permission checks, tenant
 * filters and audit are exactly those of a direct request. A job whose worker died is resumed
 * (V2): notifications' sweeper publishes `background-job-resume`, the subscription below runs the
 * next attempt as the same member, and the import carries on from its checkpoint.
 */

/** Run one queued job as its starter. Internal: only people's own worker calls it. */
export const runPeopleJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/jobs/run" },
  async (req: { jobId: string; attempt?: number }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        attempt: req.attempt,
        handlers: {
          importAthletes: (body, progress) => runAthleteImportJob(a, JSON.parse(body), progress),
          importGuardians: (body, progress) => runGuardianImportJob(a, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(peopleJobRequested, "people-jobs", {
  handler: async (msg) => {
    await people.runPeopleJob({ jobId: msg.jobId }, { authData: readStoredAuthData(msg.actor) });
  },
  // A long import outlives any deadline; it is never retried blindly. A redelivery finds the
  // attempt already leased and returns; a lost worker is resumed below (V2).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of people's jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "people-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "people",
      store: jobInputs,
      msg,
      run: (actor, req) => people.runPeopleJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
