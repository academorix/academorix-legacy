import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { finance } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { runQueuedJob } from "../../lib/queued-jobs";
import { jobs } from "./job-ports";
import { runPayRunExport } from "./api";
import { jobInputs } from "./cache";
import { financeJobRequested } from "./events";
import { runLedgerExport } from "./journal";

/*
 * finance's background worker (row 20.14; `lib/queued-jobs.ts`). The ledger journal and a pay
 * run's bank file answer at once with a job; the subscription below builds the file by calling
 * `runFinanceJob` as the member who asked, so the permission checks, tenant filters and audit
 * are exactly those of a direct request. The file is stored by platform/files for that member
 * alone and removed after a day.
 */

/** Run one queued job as its starter. Internal: only finance's own worker calls it. */
export const runFinanceJob = api(
  { expose: false, auth: true, method: "POST", path: "/internal/finance/jobs/run" },
  async (req: { jobId: string }): Promise<void> =>
    guard(async () => {
      const a = tenantCaller();
      await runQueuedJob({
        jobs,
        store: jobInputs,
        actor: a,
        jobId: req.jobId,
        handlers: {
          exportLedgerJournal: (body, progress) =>
            runLedgerExport(a, req.jobId, JSON.parse(body), progress),
          exportPayRun: (body) => runPayRunExport(a, req.jobId, JSON.parse(body)),
        },
      });
    }),
);

export const _jobWorker = new Subscription(financeJobRequested, "finance-jobs", {
  handler: async (msg) => {
    await finance.runFinanceJob({ jobId: msg.jobId }, { authData: msg.actor });
  },
  // Never retried blindly: a redelivery finds the input claimed and returns; a lost worker
  // shows as a failed (stale) job and the member exports again.
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
