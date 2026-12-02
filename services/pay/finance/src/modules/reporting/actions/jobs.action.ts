import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { finance } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { resumeQueuedJob, runQueuedJob } from "#lib/queued-jobs";
import { readStoredAuthData } from "#lib/stored-auth-data";
import { backgroundJobResume } from "../../../../../../platform/notifications/src/infra/topics";
import { jobs } from "../functions/job-ports.function";
import { runPayRunExport } from "../../finance/actions/api.action";
import { jobInputs } from "./job-inputs.action";
import { financeJobRequested } from "../../../infra/topics";
import { runLedgerExport } from "./journal.action";

/*
 * finance's background worker (row 20.14; `platform/service-kit/queued-jobs.ts`). The ledger journal and a pay
 * run's bank file answer at once with a job; the subscription below builds the file by calling
 * `runFinanceJob` as the member who asked, so the permission checks, tenant filters and audit
 * are exactly those of a direct request. The file is stored by platform/files for that member
 * alone and removed after a day. A job whose worker died is resumed (V2) by the subscription at
 * the end: the next attempt finishes with the file an earlier attempt stored, if it got that far.
 */

/** Run one queued job as its starter. Internal: only finance's own worker calls it. */
export const runFinanceJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/finance/jobs/run" },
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
          exportLedgerJournal: (body, progress) =>
            runLedgerExport(a, req.jobId, JSON.parse(body), progress),
          exportPayRun: (body, progress) =>
            runPayRunExport(a, req.jobId, JSON.parse(body), progress),
        },
      });
    }),
);

export const _jobWorker = new Subscription(financeJobRequested, "finance-jobs", {
  handler: async (msg) => {
    await finance.runFinanceJob({ jobId: msg.jobId }, { authData: readStoredAuthData(msg.actor) });
  },
  // Never retried blindly: a redelivery finds the attempt already leased and returns; a lost
  // worker is resumed below (V2).
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/** V2: the next attempt of one of finance's jobs (a resume or a member's retry). */
export const _jobResume = new Subscription(backgroundJobResume, "finance-job-resume", {
  handler: (msg) =>
    resumeQueuedJob({
      service: "finance",
      store: jobInputs,
      msg,
      run: (actor, req) => finance.runFinanceJob(req, { authData: actor }),
    }),
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
