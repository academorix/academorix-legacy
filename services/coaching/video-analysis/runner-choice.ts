// Academorix file contract:
// Purpose: which runner each kind of video work uses (one global flag per kind) and the server-side refusal of "cloudrun" before the video privacy assessment is signed.
// Boundary: pure functions over the flag values the service read; no Encore, no database, no network.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: docs/adr/0073-video-analysis-cpu-doha.md

/*
 * One runner flag per kind of video work (ADR 0073), so switching one kind real never makes
 * another throw (before, `video.analysis.runner` drove matches, highlights and skills at once):
 *
 * | kind         | flag                       | values                            |
 * | ------------ | -------------------------- | --------------------------------- |
 * | `match`      | `video.analysis.runner`    | fake, rfdetr, batch, cloudrun     |
 * | `highlights` | `video.highlights.runner`  | fake, cloudrun                    |
 * | `skills`     | `video.skills.runner`      | fake, cloudrun                    |
 * | `trialDay`   | `video.trialDay.runner`    | fake, cloudrun                    |
 *
 * Every flag is "fake" in every environment and global only (packages/academorix/api flags.ts).
 * "cloudrun" is the CPU Cloud Run job in me-central1 (Doha). The video service refuses it at
 * selection, before any row or upload changes, unless `video.privacy.assessmentSigned` is on, as
 * read by the server from the flag store (`access.ts` `runnerChoice`); the flag's value alone
 * never turns it on. While the environment has no Cloud Run job wired, a signed assessment still
 * gets a refusal, with its own message.
 */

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
  match: ["fake", "rfdetr", "batch", "cloudrun"],
  highlights: ["fake", "cloudrun"],
  skills: ["fake", "cloudrun"],
  trialDay: ["fake", "cloudrun"],
} as const satisfies Record<VideoRunnerKind, readonly string[]>;

export const CLOUDRUN = "cloudrun";

/** What the server read when it chose: the kind's flag value and the privacy switch. */
export interface RunnerChoice {
  kind: VideoRunnerKind;
  value: string;
  /** `video.privacy.assessmentSigned` from the store (false when it can't be read). */
  assessmentSigned: boolean;
}

export const CLOUDRUN_NEEDS_ASSESSMENT =
  "is refused until the video privacy assessment is signed (video.privacy.assessmentSigned, docs/policies/dpia-video-analysis.md)";
export const CLOUDRUN_UNAVAILABLE =
  "has no Cloud Run job in this environment yet (ADR 0073); the fake stays in use";

/** How each kind names itself in a refusal. */
export const KIND_LABEL: Record<VideoRunnerKind, string> = {
  match: "Video analysis",
  highlights: "Highlight clip",
  skills: "Skills scoring",
  trialDay: "Trial day",
};

/**
 * The refusal for a "cloudrun" choice, or null when the value is anything else (the kind's own
 * selection then decides). Without a signed assessment the answer is always a refusal; with one,
 * it is still a refusal until the environment's Cloud Run job is wired (`cloudRunReady`).
 */
export function cloudRunRefusal(
  choice: Pick<RunnerChoice, "kind" | "value" | "assessmentSigned">,
  cloudRunReady = false,
): string | null {
  if (choice.value.trim() !== CLOUDRUN) return null;
  const who = `${KIND_LABEL[choice.kind]} runner "cloudrun"`;
  if (!choice.assessmentSigned) return `${who} ${CLOUDRUN_NEEDS_ASSESSMENT}`;
  if (!cloudRunReady) return `${who} ${CLOUDRUN_UNAVAILABLE}`;
  return null;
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
  return `Trial day runner "${v.slice(0, 20)}" is not a trial day runner: only "fake" or, once the video privacy assessment is signed, "cloudrun"`;
}
