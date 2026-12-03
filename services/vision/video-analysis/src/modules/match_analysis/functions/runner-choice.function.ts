// Academorix file contract:
// Purpose: which runner each kind of video work uses (one flag per kind, global default, one-academy pilot override) and the server-side refusal of "cloudrun" before the video privacy assessment is signed, of "cloudrun-gpu" before the EU / US transfer is assessed too (never by an academy override), of "batch" outright, and which runner may read an original.
// Boundary: pure functions over the flag values the service read; no Encore, no database, no network.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

/*
 * One runner flag per kind of video work (ADR 0073), so switching one kind real never makes
 * another throw (before, `video.analysis.runner` drove matches, highlights and skills at once):
 *
 * | kind         | flag                       | values                                      |
 * | ------------ | -------------------------- | ------------------------------------------- |
 * | `match`      | `video.analysis.runner`    | fake, rfdetr, batch, cloudrun, cloudrun-gpu |
 * | `highlights` | `video.highlights.runner`  | fake, cloudrun, cloudrun-gpu                |
 * | `skills`     | `video.skills.runner`      | fake, cloudrun, cloudrun-gpu                |
 * | `trialDay`   | `video.trialDay.runner`    | fake, cloudrun, cloudrun-gpu                |
 *
 * Every flag is "fake" in every environment; an operator may override it for one academy (the
 * pilot, below), never per member (packages/academorix/api flags.ts).
 * "cloudrun" is the CPU Cloud Run job in me-central1 (Doha). The video service refuses it at
 * selection, before any row or upload changes, unless `video.privacy.assessmentSigned` is on, as
 * read by the server from the flag store (`access.ts` `runnerChoice`); the flag's value alone
 * never turns it on. While the environment has no Cloud Run job wired, a signed assessment still
 * gets a refusal, with its own message.
 *
 * "cloudrun-gpu" is the GPU Cloud Run job in europe-west4 (the EU; ADR 0073 addendum, owner
 * decision 27 Nov 2026): the stored video stays in Doha and the job reads one temporary copy of the
 * face-blurred video made in Doha first (ADR 0073 phase B), never the original. It is refused unless
 * BOTH `video.privacy.assessmentSigned` and `video.privacy.gpuTransferAssessed` (the assessment of
 * processing in the EU or the US; the infra variable `gpu_transfer_assessed`) are on, as read by the
 * server. The US job (us-central1) is used only while `video.gpu.usFallback` is on
 * (cloudrun-config.ts `cloudRunSelection`).
 *
 * The pilot (ACA-2506): the runner flags may be overridden for ONE academy (the tenant layer, set
 * by a Platform Operator; apps/academorix/docs/src/internal/runbooks/vision-pilot.md); their global defaults stay "fake". The
 * privacy switches stay global only. Precedence: a tenant override can choose "cloudrun" (the Doha
 * CPU job, which needs only the signed assessment), but it can never turn the GPU on: "cloudrun-gpu"
 * still needs the GLOBAL `video.privacy.gpuTransferAssessed` from the store, which no academy can
 * override (`cloudRunRefusal`, `gpuOverrideRefusal`).
 *
 * "batch" (AWS Batch, ADR 0045) is refused outright (`BATCH_REFUSED`): video never goes to AWS, and
 * no runner outside Doha may read an original (the Doha blur rule, owner ruling 28 Nov 2026).
 */

import { waitsForCapacity } from "../../cloudrun/functions/worker-target.function";

export const VIDEO_RUNNER_KINDS = ["match", "highlights", "skills", "trialDay"] as const;
export type VideoRunnerKind = (typeof VIDEO_RUNNER_KINDS)[number];

/** The global flag that picks each kind's runner. */
export const RUNNER_FLAGS = {
  match: "video.analysis.runner",
  highlights: "video.highlights.runner",
  skills: "video.skills.runner",
  trialDay: "video.trialDay.runner",
} as const satisfies Record<VideoRunnerKind, string>;

/** The values each kind's flag accepts (the catalogue's enum, mirrored for the service's checks). */
export const RUNNER_VALUES = {
  match: ["fake", "rfdetr", "batch", "cloudrun", "cloudrun-gpu"],
  highlights: ["fake", "cloudrun", "cloudrun-gpu"],
  skills: ["fake", "cloudrun", "cloudrun-gpu"],
  trialDay: ["fake", "cloudrun", "cloudrun-gpu"],
} as const satisfies Record<VideoRunnerKind, readonly string[]>;

export const CLOUDRUN = "cloudrun";
/** The GPU Cloud Run job in the EU (US fallback off by default); stored on the job row as is. */
export const CLOUDRUN_GPU = "cloudrun-gpu";
/** The runners on Cloud Run: the same job runner, signed protocol, kind jobs and poll. */
export const CLOUD_RUN_RUNNERS = [CLOUDRUN, CLOUDRUN_GPU] as const;
export type CloudRunRunnerName = (typeof CLOUD_RUN_RUNNERS)[number];
export const isCloudRunRunner = (name: string | null | undefined): name is CloudRunRunnerName =>
  (CLOUD_RUN_RUNNERS as readonly string[]).includes((name ?? "").trim());

/**
 * The global switches the server reads from the flag store (operator-set, never per academy):
 * the signed video privacy assessment, the EU / US GPU transfer assessment and the US GPU fallback.
 * Named here so every read (`storeSwitch` in access.ts, `globalSwitch` in batch-runner.ts, blur.ts)
 * passes one of these, and the flag catalogue's coverage check sees each key as read.
 */
export const ASSESSMENT_SIGNED_FLAG = "video.privacy.assessmentSigned";
export const GPU_TRANSFER_FLAG = "video.privacy.gpuTransferAssessed";
export const US_FALLBACK_FLAG = "video.gpu.usFallback";
/** A global video switch read from the store. */
export type VideoStoreSwitch =
  | typeof ASSESSMENT_SIGNED_FLAG
  | typeof GPU_TRANSFER_FLAG
  | typeof US_FALLBACK_FLAG;

/** What the server read when it chose: the kind's flag value and the privacy switch. */
export interface RunnerChoice {
  kind: VideoRunnerKind;
  value: string;
  /** `video.privacy.assessmentSigned` from the store (false when it can't be read). */
  assessmentSigned: boolean;
  /**
   * `video.privacy.gpuTransferAssessed` from the store (false when it can't be read or not asked):
   * read only for "cloudrun-gpu".
   */
  gpuTransferAssessed?: boolean;
  /** `video.gpu.usFallback` from the store (false unless set): read only for "cloudrun-gpu". */
  usFallback?: boolean;
}

export const CLOUDRUN_NEEDS_ASSESSMENT =
  "is refused until the video privacy assessment is signed (video.privacy.assessmentSigned, apps/academorix/docs/src/internal/policies/dpia-video-analysis.md)";
export const CLOUDRUN_UNAVAILABLE =
  "has no Cloud Run job in this environment yet (ADR 0073); the fake stays in use";
export const GPU_NEEDS_TRANSFER_ASSESSMENT =
  "is refused until processing in the EU or the US is assessed (video.privacy.gpuTransferAssessed, apps/academorix/docs/src/internal/policies/dpia-video-analysis.md)";
export const GPU_UNAVAILABLE =
  "has no GPU Cloud Run job in this environment yet (ADR 0073 addendum); the fake stays in use";

/**
 * Which GPU jobs a "cloudrun-gpu" choice uses: the EU job; the US job only while `usFallback` is
 * on, then as the fallback when the EU refuses for capacity, or as the job itself while the EU job
 * isn't wired. Without the switch the US job is never chosen, wired or not.
 */
export function chooseGpuJobs<T>(
  eu: T | null,
  us: T | null,
  usFallback: boolean,
): { primary: T | null; fallback: T | null } {
  const usAllowed = usFallback ? us : null;
  return eu ? { primary: eu, fallback: usAllowed } : { primary: usAllowed, fallback: null };
}

/** A stored job's Cloud Run runner (its row says which job ran it); the CPU job for older rows. */
export const cloudRunRunnerOfRow = (runner: string | null | undefined): CloudRunRunnerName =>
  isCloudRunRunner(runner) ? (runner.trim() as CloudRunRunnerName) : CLOUDRUN;

/** What the selectors take from the server's choice (never from a client). */
export function choiceGates(choice: RunnerChoice): {
  assessmentSigned: boolean;
  gpuTransferAssessed: boolean;
  usFallback: boolean;
} {
  return {
    assessmentSigned: choice.assessmentSigned,
    gpuTransferAssessed: choice.gpuTransferAssessed === true,
    usFallback: choice.usFallback === true,
  };
}

/**
 * The superseded AWS Batch runner (ADR 0045) is refused at selection, whatever its runtime: the
 * Doha blur rule (owner ruling 28 Nov 2026) lets nothing outside Doha read an original, and video is
 * never processed on AWS (ADR 0073).
 */
export const BATCH_REFUSED =
  'Video analysis runner "batch" is refused: no runner outside Doha may read an original video, only a face-blurred copy made in Doha first (ADR 0073 phase B, the Doha blur rule), and video is never processed on AWS';

/**
 * Which runner may be given read links of the ORIGINAL video (`raw/`): only the Doha CPU job
 * ("cloudrun", me-central1), where the stored video already is. Every other remote runner (the
 * GPU job, "batch", any runner added later, a value with stray spaces) gets only the face-blurred
 * copy in `derived/` or is refused (batch-runner.ts `attemptInput`). Fail closed: exact match only.
 */
export const rawInputAllowed = (runner: string | null | undefined): boolean => runner === CLOUDRUN;

/**
 * The pilot precedence for a GPU choice (ACA-2506): "cloudrun-gpu" is refused while the GLOBAL
 * `video.privacy.gpuTransferAssessed` (from the store, global only) is off, whichever layer chose
 * the runner, a one-academy override included. Null for any other value or once it is on (the
 * other gates in `cloudRunRefusal` still apply).
 */
export function gpuOverrideRefusal(
  choice: Pick<RunnerChoice, "kind" | "value" | "gpuTransferAssessed">,
): string | null {
  const v = choice.value.trim();
  if (v !== CLOUDRUN_GPU || choice.gpuTransferAssessed === true) return null;
  return `${KIND_LABEL[choice.kind]} runner "${v}" ${GPU_NEEDS_TRANSFER_ASSESSMENT}`;
}

/** How each kind names itself in a refusal. */
export const KIND_LABEL: Record<VideoRunnerKind, string> = {
  match: "Video analysis",
  highlights: "Highlight clip",
  skills: "Skills scoring",
  trialDay: "Trial day",
};

/**
 * The refusal for a "cloudrun" or "cloudrun-gpu" choice, or null when the value is anything else
 * (the kind's own selection then decides). Without a signed assessment the answer is always a
 * refusal; "cloudrun-gpu" also needs the transfer assessment; with them, it is still a refusal until
 * the environment's job is wired (`cloudRunReady`).
 */
export function cloudRunRefusal(
  choice: Pick<RunnerChoice, "kind" | "value" | "assessmentSigned" | "gpuTransferAssessed">,
  cloudRunReady = false,
): string | null {
  const v = choice.value.trim();
  if (!isCloudRunRunner(v)) return null;
  const who = `${KIND_LABEL[choice.kind]} runner "${v}"`;
  if (!choice.assessmentSigned) return `${who} ${CLOUDRUN_NEEDS_ASSESSMENT}`;
  const gpu = gpuOverrideRefusal(choice);
  if (gpu) return gpu;
  if (!cloudRunReady)
    return `${who} ${v === CLOUDRUN_GPU ? GPU_UNAVAILABLE : CLOUDRUN_UNAVAILABLE}`;
  return null;
}

/**
 * Whether a choice waits for processing capacity instead of running or being refused (ACA-3996):
 * a Cloud Run value whose every gate passed (the signed assessment and, for the GPU, the transfer
 * assessment: `cloudRunRefusal` with the job taken as wired answers null) while nothing can be
 * dispatched (`dispatchReady` false: no worker target). A gate that fails is still a refusal; any
 * other value never waits.
 */
export function choiceWaitsForCapacity(
  choice: Pick<RunnerChoice, "kind" | "value" | "assessmentSigned" | "gpuTransferAssessed">,
  dispatchReady: boolean,
): boolean {
  const remote = isCloudRunRunner(choice.value.trim());
  return waitsForCapacity({
    remote,
    gatesPassed: remote && cloudRunRefusal(choice, true) === null,
    dispatchReady,
  });
}

/**
 * A trial day runs only "fake" or "cloudrun": the local worker never gets the trial video staged
 * and the batch seam is never given its academy, so both are refused up front (whatever the store
 * holds). Null when the value may go on to selection.
 */
export function trialDayRefusal(value: string): string | null {
  const v = value.trim();
  const allowed: readonly string[] = RUNNER_VALUES.trialDay;
  if (allowed.includes(v)) return null;
  return `Trial day runner "${v.slice(0, 20)}" is not a trial day runner: only "fake" or, once the video privacy assessment is signed, "cloudrun" or "cloudrun-gpu"`;
}
