import { api } from "encore.dev/api";

import { retentionAll } from "../services/retention";
import { handoffsAll, sweepAll } from "../listeners/takedown";
import { runJobs } from "../services/worker";

/*
 * Cron targets (jobs.ts). Not exposed; counts only.
 *
 *   POST /internal/showcase/run-jobs     every minute: claim and render queued jobs
 *   POST /internal/showcase/takedown     every 5 minutes: the take-down sweep (requirement 6)
 *   POST /internal/showcase/handoffs     every 15 minutes: hand-offs a take-down still owes
 *   POST /internal/showcase/retention    daily: drafts, unpublished and taken-down outputs
 */

/** Jobs one run takes (the cron runs every minute). */
const RUN_BATCH = 4;

export const runRenderJobs = api(
  { expose: false, method: "POST", path: "/internal/showcase/run-jobs" },
  async (): Promise<{ claimed: number; done: number }> => runJobs(RUN_BATCH),
);

export const takedownSweep = api(
  { expose: false, method: "POST", path: "/internal/showcase/takedown" },
  async (): Promise<{ tenants: number; outputs: number }> => sweepAll(),
);

export const takedownHandoffs = api(
  { expose: false, method: "POST", path: "/internal/showcase/handoffs" },
  async (): Promise<{ done: number; waiting: number }> => handoffsAll(),
);

export const retentionSweep = api(
  { expose: false, method: "POST", path: "/internal/showcase/retention" },
  async (): Promise<{ tenants: number; outputs: number; pieces: number }> => retentionAll(),
);
