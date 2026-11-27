// Academorix file contract:
// Purpose: the "cloudrun" runner — the Doha CPU job on Cloud Run (ADR 0073): run one execution per job of any kind (a match, a highlight cut, a skills clip, a trial day) with per-job overrides, and the poll that settles executions whose callback was lost (failed, cancelled, timed out, finished without a result).
// Boundary: hands Cloud Run only the job id, the academy's public id, the callback URL and the job's enrol token; the worker's signed calls, result loading, outputs cleanup and allowance settling are batch-runner.ts's, shared with the GPU job.
// Runtime: encore service (video-analysis)
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

import { warn } from "encore.dev/log";
import { APIError } from "encore.dev/api";

import { failBatchJob, loadBatchResult, type PollOutcome } from "./batch-runner";
import { attemptSeconds } from "./batch-plan";
import { failureCode } from "./cloudrun-client";
import type { CloudRunRuntime } from "./cloudrun-config";
import { VideoJobRow, type VideoJob } from "./entities";
import { inTenant } from "./pipeline";
import type { RunOutcome, VideoJobRunner, VideoJobSpec } from "./runner";
import { deriveEnrolKey } from "./worker-auth";

/*
 * The same flow as the GPU job (batch-runner.ts module comment), on Cloud Run:
 *
 *   submit    startWorkflow -> CloudRunJobRunner.run: `jobs.run` with overrides for this one job —
 *             task count 1, the attempt timeout (3x the video's length, at least 15 minutes) and
 *             four environment values. The job is `queued` with a deadline; the execution's name
 *             is its external id.
 *   start     accepted once per task attempt, only while Cloud Run reports the execution running;
 *             a retried attempt (the job's max retries) may start again (attempt = retries + 1).
 *   outputs / complete   exactly as the GPU job's.
 *   poll      past its deadline -> cancel the execution, failed `timeout`; the execution failed or
 *             was cancelled -> failed with Cloud Run's code mapped (`timeout`, `cancelled`,
 *             `worker_failed`); succeeded but no `complete` -> the stored result is loaded, else
 *             failed `no_result`; gone (deleted) -> failed `worker_failed`.
 *
 * The CPU seconds the job used are metered in `gpuSeconds`, like the GPU job's, at least the wall
 * time since the accepted start (loadBatchResult).
 */

export class CloudRunJobRunner implements VideoJobRunner {
  readonly name = "cloudrun" as const;
  readonly needsLocalVideo = false;

  constructor(readonly runtime: CloudRunRuntime) {}

  async run(spec: VideoJobSpec): Promise<RunOutcome> {
    if (!spec.tenantId) throw APIError.internal("cloud run runner needs the job's academy");
    const r = await this.runKind({
      jobId: spec.jobId,
      tenantId: spec.tenantId,
      durationS: spec.durationS,
    });
    return { kind: "submitted", externalId: r.externalId };
  }

  /**
   * One execution for one job of any kind (kind-jobs.ts): the same four values whatever the work.
   * The kind and the spec reach the worker only in the signed `start` answer, from our row.
   */
  async runKind(job: {
    jobId: string;
    tenantId: string;
    durationS: number | null;
  }): Promise<{ externalId: string }> {
    // Visible to anyone who can read the execution: no key that reads video, only ids, the
    // callback URL and the enrol token, which starts one attempt once (batch-runner.ts).
    const env = [
      { name: "VIDEO_JOB_ID", value: job.jobId },
      { name: "VIDEO_TENANT_ID", value: job.tenantId },
      { name: "VIDEO_CALLBACK_URL", value: this.runtime.callbackUrl },
      {
        name: "VIDEO_ENROL_TOKEN",
        value: deriveEnrolKey(this.runtime.secret, job.tenantId, job.jobId),
      },
    ];
    const r = await this.runtime.client.runJob({
      env,
      timeoutSeconds: attemptSeconds(job.durationS),
    });
    return { externalId: r.execution };
  }
}

/** One academy's open Cloud Run jobs against Cloud Run's own view (the callback's fallback). */
export async function pollCloudRunTenant(
  tenantId: string,
  rt: CloudRunRuntime,
  now = new Date(),
): Promise<PollOutcome> {
  const out: PollOutcome = { checked: 0, timedOut: 0, failed: 0, loaded: 0 };
  const open = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, { runner: "cloudrun", status: { $in: ["queued", "running"] } }),
  );
  out.checked = open.length;
  for (const j of open) {
    // A job whose execution was never recorded still ends: a day after it was created.
    const deadline = j.deadlineAt ?? new Date(j.createdAt.getTime() + 86_400_000);
    if (deadline.getTime() < now.getTime()) {
      if (j.externalId)
        await rt.client
          .cancelExecution(j.externalId)
          .catch((e) => warn("video: cloud run cancel failed", { job: j.id, error: errorText(e) }));
      await failBatchJob(tenantId, j.id, "timeout");
      out.timedOut++;
      continue;
    }
    if (!j.externalId) continue;
    const v = await rt.client.getExecution(j.externalId);
    if (!v) {
      await failBatchJob(tenantId, j.id, "worker_failed");
      out.failed++;
    } else if (v.state === "failed" || v.state === "cancelled") {
      const code = failureCode(v);
      await failBatchJob(tenantId, j.id, code, code === "cancelled" ? "cancelled" : "failed");
      out.failed++;
    } else if (v.state === "succeeded" && j.status === "running") {
      if (await loadOrFail(tenantId, j)) out.loaded++;
      else out.failed++;
    } else if (v.state === "succeeded") {
      // Finished without ever calling start: nothing ran against our video.
      await failBatchJob(tenantId, j.id, "no_result");
      out.failed++;
    }
  }
  return out;
}

async function loadOrFail(tenantId: string, j: VideoJob): Promise<boolean> {
  try {
    if (await loadBatchResult(tenantId, j)) return true;
    await failBatchJob(tenantId, j.id, "no_result");
    return false;
  } catch {
    return false;
  }
}

const errorText = (e: unknown) => (e instanceof Error ? e.message.slice(0, 120) : "unknown");
