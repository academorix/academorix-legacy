// Academorix file contract:
// Purpose: the kill switches a running video job answers to (ACA-2506): which academy switch each kind of work needs (video.analysis for a match, and so on), and the stop a worker's signed call gets when any switch is off now — the academy's, the global signed assessment for a Cloud Run job, and the global GPU transfer assessment for a GPU job.
// Boundary: pure functions over a job's kind, runner and the switch values the service read; no Encore, no database, no network.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B), apps/academorix/docs/src/internal/runbooks/vision-pilot.md

import type { VideoJobKind } from "../../kind/functions/kind-jobs-rules.function";
import {
  CLOUDRUN_GPU,
  isCloudRunRunner,
} from "../../match_analysis/functions/runner-choice.function";

/*
 * Switching off stops work that is already running, not only new work. Every signed worker call
 * that moves a job on (`start`, the `input` refresh, `outputs`, a succeeded `complete`), the poll
 * before it loads a finished job's stored result, and every release of a held GPU job reads the
 * switches again, on the server, from the flag store:
 *
 * | job                             | academy switch(es)                    | global                |
 * | ------------------------------- | ------------------------------------- | --------------------- |
 * | `match`                         | `video.analysis`                      | assessmentSigned      |
 * | `highlights`                    | `video.analysis`, `video.highlights`  | assessmentSigned      |
 * | `skills`                        | `video.skillsChallenges`              | assessmentSigned      |
 * | `trial_analysis`, `trial_clips` | `video.trialDay`                      | assessmentSigned      |
 * | `blur`                          | its owner's (match, skills, trial)    | assessmentSigned      |
 * | `tracking` (ADR 0080)           | `video.analysis`, `.dataPlatform`     | assessmentSigned      |
 * | any job on "cloudrun-gpu"       | as its kind                           | + gpuTransferAssessed |
 *
 * Off: the call answers 409 `{ error: "stopped", code: "switched_off" }` (the worker stops on a
 * 4xx), the execution is cancelled and the job fails `switched_off` (its outputs removed, its
 * videos given back; a result is never loaded). A switch that can't be read answers 503 and the
 * worker retries: a flag store outage neither stops work nor lets it through unread.
 */

/** The job's error code, and the stop answer's code, when a kill switch stopped it. */
export const SWITCHED_OFF = "switched_off";

export type AcademySwitch =
  | "video.analysis"
  | "video.highlights"
  | "video.skillsChallenges"
  | "video.trialDay"
  | "video.analysis.dataPlatform";

/** Why a running job is stopped (the job's log; never shown to a family). */
export type KillSwitchReason = "academy_switched_off" | "assessment_unsigned" | "gpu_switched_off";

/**
 * The academy switches a job of this kind needs, all on. A blur pass follows its owner (the blur's
 * `owner_id`: vmt_ a match, ska_ a skills attempt, vts_ a trial session); null when the owner is not
 * one of those (the job is then stopped: fail closed).
 */
export function academySwitchesFor(
  kind: VideoJobKind,
  blurOwnerId: string | null,
): AcademySwitch[] | null {
  switch (kind) {
    case "match":
      return ["video.analysis"];
    case "highlights":
      return ["video.analysis", "video.highlights"];
    case "skills":
      return ["video.skillsChallenges"];
    case "trial_analysis":
    case "trial_clips":
      return ["video.trialDay"];
    case "tracking":
      // A recompute or rewrite of a match's tracking file (ADR 0080): off, it stops, and a rewrite
      // still owed deletes the file instead (tracking-store.ts, fail closed).
      return ["video.analysis", "video.analysis.dataPlatform"];
    case "blur": {
      const owner = blurOwnerId ?? "";
      if (owner.startsWith("vmt_")) return ["video.analysis"];
      if (owner.startsWith("ska_")) return ["video.skillsChallenges"];
      if (owner.startsWith("vts_")) return ["video.trialDay"];
      return null;
    }
  }
}

/** The switches as the server read them now. */
export interface SwitchState {
  /** Every academy switch the job's kind needs is on (false when the owner is unknown). */
  academyOn: boolean;
  /** `video.privacy.assessmentSigned`, from the store (global only). */
  assessmentSigned: boolean;
  /** `video.privacy.gpuTransferAssessed`, from the store (global only, never per academy). */
  gpuTransferAssessed: boolean;
}

/**
 * A global switch as the flag store answered it: its value when read from the store; null when
 * only the catalogue default was served (`source: "defaults"`, the store unreadable), which
 * decides nothing: the worker's call answers 503 and is retried, never a stop on a guess.
 */
export function globalSwitchAnswer(f: { on: boolean; source: string }): boolean | null {
  return f.source === "store" ? f.on : null;
}

/** Why this job must stop now, or null while every switch it answers to is on. */
export function killSwitchReason(runner: string, s: SwitchState): KillSwitchReason | null {
  if (!s.academyOn) return "academy_switched_off";
  if (isCloudRunRunner(runner) && !s.assessmentSigned) return "assessment_unsigned";
  if (runner.trim() === CLOUDRUN_GPU && !s.gpuTransferAssessed) return "gpu_switched_off";
  return null;
}
