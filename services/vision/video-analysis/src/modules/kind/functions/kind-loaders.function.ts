// Academorix file contract:
// Purpose: hands a finished Doha CPU job's result to the loader of its kind (a highlight cut, a skills clip, a trial day's analysis or clips, a blur pass), and a failed job's code to that kind's records.
// Boundary: acts as the person who started the job (a server-built caller with no grants; the tenant from our row); a match is pipeline.ts's, never routed here.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import { starterCaller } from "../../match_analysis/services/batch-runner.service";
import { failBlur, loadBlurResult } from "../../blur/services/blur.service";
import type { VideoJob } from "../../../database/entities/entities";
import { registerKindLoaders, type KindLoader } from "./kind-registry.function";
import { failCloudRunCut, loadCloudRunCut } from "../../highlights/services/highlights.service";
import {
  failCloudRunSkill,
  loadCloudRunSkill,
} from "../../skills_challenges/services/skills-pipeline.service";
import {
  failCloudRunTrial,
  loadCloudRunTrialAnalysis,
  loadCloudRunTrialClips,
} from "../../trial_day/services/trial-day.service";
import { failTrackingJob, loadTrackingResult } from "../../video_analysis/functions/tracking-jobs";

/*
 * Each loader is idempotent: a result loaded twice (the worker's `complete` and the poll after a
 * lost answer) stores nothing twice, because each skips what is no longer waiting (reels and
 * assessments no longer `cutting`, an attempt no longer `processing`, a session no longer
 * `analysing`). A loader answers a stable refusal code for a result it refuses (the job then fails
 * with it) and throws for anything else (the job stays running; the next poll loads it again).
 */

/** Load another kind's result; a refusal code, or null once loaded. */
export async function loadKindResult(
  tenantId: string,
  job: VideoJob,
  result: Record<string, unknown>,
): Promise<string | null> {
  const a = starterCaller(tenantId, job);
  switch (job.kind) {
    case "highlights":
      return loadCloudRunCut(a, job, result);
    case "trial_clips":
      return loadCloudRunTrialClips(a, job, result);
    case "trial_analysis":
      return loadCloudRunTrialAnalysis(a, job, result);
    case "skills":
      return loadCloudRunSkill(a, job, result);
    case "blur":
      return loadBlurResult(tenantId, job, result);
    case "tracking":
      return loadTrackingResult(tenantId, job, result);
    default:
      return "invalid_result";
  }
}

/** The job failed, timed out or was cancelled: the kind's records still waiting fail with it. */
export async function failKind(tenantId: string, job: VideoJob, code: string): Promise<void> {
  switch (job.kind) {
    case "highlights":
      return failCloudRunCut(tenantId, job, code);
    case "trial_analysis":
    case "trial_clips":
      return failCloudRunTrial(tenantId, job, code);
    case "skills":
      return failCloudRunSkill(tenantId, job, code);
    case "blur":
      return failBlur(tenantId, job, code);
    case "tracking":
      return failTrackingJob(tenantId, job, code);
    default:
      return;
  }
}

// Registered once, when the service loads this module (the worker endpoint imports it): the signed
// protocol (batch-runner.ts) reaches the kinds only through the registry, so no import cycle.
const loader: KindLoader = { load: loadKindResult, fail: failKind };
registerKindLoaders({
  highlights: loader,
  skills: loader,
  trial_analysis: loader,
  trial_clips: loader,
  blur: loader,
  tracking: loader,
});
