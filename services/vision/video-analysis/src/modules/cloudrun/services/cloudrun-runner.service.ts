// Academorix file contract:
// Purpose: the Cloud Run runners — "cloudrun", the Doha CPU job (ADR 0073), and "cloudrun-gpu", the EU GPU job with its US fallback (ADR 0073 addendum): run one execution per job of any kind (a match, a highlight cut, a skills clip, a trial day) with per-job overrides, and the poll that settles executions whose callback was lost (failed, cancelled, timed out, finished without a result).
// Boundary: hands Cloud Run only the job id, the academy's public id, the callback URL and the job's enrol token; the worker's signed calls, result loading, outputs cleanup and allowance settling are batch-runner.ts's, shared with the GPU job.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { warn } from "encore.dev/log";
import { APIError } from "encore.dev/api";

import {
  failBatchJob,
  loadBatchResult,
  pollSwitchGate,
  type PollOutcome,
} from "../../match_analysis/services/batch-runner.service";
import { attemptSeconds } from "../../match_analysis/functions/batch-plan.function";
import {
  failureCode,
  isExecutionOf,
  withCapacityFallback,
} from "../functions/cloudrun-client.function";
import { cloudRunnerOf, type CloudRunRuntime } from "./cloudrun-config.service";
import { VideoJobRow, type VideoJob } from "../../../database/entities/entities";
import { inTenant } from "../../match_analysis/services/pipeline.service";
import type {
  RunOutcome,
  VideoJobRunner,
  VideoJobSpec,
} from "../../match_analysis/services/runner.service";
import { deriveEnrolKey } from "../../match_analysis/functions/worker-auth.function";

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
 *             `worker_failed`); succeeded but no `complete` -> the kill switches are read again
 *             (off -> failed `switched_off`, nothing loaded; unreadable -> the next round), then
 *             the stored result is loaded, else failed `no_result`; gone (deleted) -> failed
 *             `worker_failed`.
 *
 * The CPU seconds the job used are metered in `gpuSeconds`, like the GPU job's, at least the wall
 * time since the accepted start (loadBatchResult).
 *
 * The GPU job (runner "cloudrun-gpu") is the same runner on another runtime: its job is in
 * europe-west4, and, only while `video.gpu.usFallback` is on, a `fallback` runtime in us-central1 is
 * tried when the EU job refuses the run for capacity (429, RESOURCE_EXHAUSTED, UNAVAILABLE). The
 * execution's name says where it ran; the reads turn it into `processedIn` (processing-place.ts).
 */

export class CloudRunJobRunner implements VideoJobRunner {
  /** "cloudrun" for the Doha CPU job, "cloudrun-gpu" for the GPU job (from the job's region). */
  readonly name: "cloudrun" | "cloudrun-gpu";
  readonly needsLocalVideo = false;

  /**
   * `fallback`: the US GPU job, given only for "cloudrun-gpu" while `video.gpu.usFallback` is on
   * (cloudrun-config.ts `cloudRunSelection`); never for the CPU job.
   */
  constructor(
    readonly runtime: CloudRunRuntime,
    readonly fallback: CloudRunRuntime | null = null,
  ) {
    this.name = cloudRunnerOf(runtime);
    if (fallback && (this.name !== "cloudrun-gpu" || cloudRunnerOf(fallback) !== "cloudrun-gpu"))
      throw new Error("only the GPU job has a fallback, and only another GPU job");
  }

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
    const runOn = async (rt: CloudRunRuntime) => {
      const env = [
        { name: "VIDEO_JOB_ID", value: job.jobId },
        { name: "VIDEO_TENANT_ID", value: job.tenantId },
        { name: "VIDEO_CALLBACK_URL", value: rt.callbackUrl },
        { name: "VIDEO_ENROL_TOKEN", value: deriveEnrolKey(rt.secret, job.tenantId, job.jobId) },
      ];
      const r = await rt.client.runJob({ env, timeoutSeconds: attemptSeconds(job.durationS) });
      return { externalId: r.execution };
    };
    // The declared US fallback, only for "no capacity" from the EU job (never a permission or
    // configuration error, which the operator must see).
    return withCapacityFallback(this.runtime, this.fallback, runOn, () =>
      warn("video: eu gpu job had no capacity, running on the us fallback", { job: job.jobId }),
    );
  }
}

/**
 * One academy's open jobs of this runtime's runner against Cloud Run's own view (the callback's
 * fallback). A GPU job's execution in the other GPU region is left to that region's runtime.
 */
export async function pollCloudRunTenant(
  tenantId: string,
  rt: CloudRunRuntime,
  now = new Date(),
): Promise<PollOutcome> {
  const out: PollOutcome = { checked: 0, timedOut: 0, failed: 0, loaded: 0 };
  const all = await inTenant(tenantId, (em) =>
    em.find(VideoJobRow, { runner: cloudRunnerOf(rt), status: { $in: ["queued", "running"] } }),
  );
  const open = all.filter((j) => !j.externalId || isExecutionOf(rt.target, j.externalId));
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
      // The kill switches are read again before a stored result is loaded, as `complete` does:
      // off → failed `switched_off`, nothing loaded; unreadable → left for the next round.
      const gate = await pollSwitchGate(tenantId, j);
      if (gate === "wait") continue;
      if (gate === "stopped") out.failed++;
      else if (await loadOrFail(tenantId, j)) out.loaded++;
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
