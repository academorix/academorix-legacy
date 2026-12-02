// Academorix file contract:
// Purpose: the kinds of video work a remote job can do (a match, a highlight cut, a skills clip, a trial day's analysis or clips, a Doha face-blur pass), which runner flag each follows, which output names each may write, and how many footage minutes each job is metered for.
// Boundary: pure functions over a job's kind and its stored worker spec; no Encore, no database, no network, no money.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md

import type { VideoRunnerKind } from "../../match_analysis/functions/runner-choice.function";

/*
 * One `video_jobs` row per remote job, whatever the work (ADR 0073 decisions 13 and 14). The Doha
 * CPU job (runner "cloudrun") runs every kind through the same signed worker protocol
 * (batch-runner.ts); the kind says what the worker does and which loader takes the result:
 *
 * | kind             | flag                      | input            | outputs                         |
 * | ---------------- | ------------------------- | ---------------- | ------------------------------- |
 * | `match`          | `video.analysis.runner`   | the match video  | result.json                     |
 * | `highlights`     | `video.highlights.runner` | the match video  | result.json, <clip/reel id>.mp4 |
 * | `skills`         | `video.skills.runner`     | the skills clip  | result.json                     |
 * | `trial_analysis` | `video.trialDay.runner`   | the trial video  | result.json                     |
 * | `trial_clips`    | `video.trialDay.runner`   | the trial video  | result.json, <clip/reel id>.mp4 |
 * | `blur`           | none: always "cloudrun"   | the original     | result.json, blurred.mp4        |
 * | `tracking`       | none: always "cloudrun"   | the tracking file| result.json (+ tracking.parquet)|
 *
 * A `blur` job is the Doha face-blur pass (ADR 0073 phase B, owner ruling 28 Nov 2026): it has no
 * flag of its own; blur.ts submits one on the Doha CPU job whenever a GPU job ("cloudrun-gpu") needs
 * a blurred copy, and the GPU job waits for it (blur-rules.ts).
 *
 * A `tracking` job (ADR 0080) recomputes a match's numbers from its tracking file, or rewrites the
 * file without the tracks no one may keep; it reads no video, has no flag of its own (the academy's
 * `video.analysis.dataPlatform` decides whether one is asked for) and runs on the Doha CPU job only.
 * A match whose stored spec says `trackingStore` may also write `tracking.parquet` beside its result.
 *
 * A clip job may write a file only for a clip or a reel its own stored spec names (decided here,
 * from our row, never from the worker), in the job's prefix of the Doha bucket; the service copies
 * each into its file slot (highlight_clip / highlight_reel / trial_clip, with their retention and
 * withdrawal deletion) when the job completes, and the prefix goes when the job settles.
 */

export const VIDEO_JOB_KINDS = [
  "match",
  "highlights",
  "skills",
  "trial_analysis",
  "trial_clips",
  "blur",
  "tracking",
] as const;
export type VideoJobKind = (typeof VIDEO_JOB_KINDS)[number];

/** The Doha face-blur pass: no flag, always the Doha CPU job, never metered in footage minutes. */
export const BLUR_KIND = "blur";
/** A tracking recompute or rewrite (ADR 0080): no flag, always the Doha CPU job, never metered. */
export const TRACKING_KIND = "tracking";
/** The kinds a runner flag picks the runner of (every kind but the blur pass and tracking work). */
export type FlaggedVideoJobKind = Exclude<VideoJobKind, typeof BLUR_KIND | typeof TRACKING_KIND>;

export const isVideoJobKind = (v: unknown): v is VideoJobKind =>
  typeof v === "string" && (VIDEO_JOB_KINDS as readonly string[]).includes(v);

/** The runner flag each kind of job follows (runner-choice.ts); the blur pass follows none. */
export const FLAG_KIND: Record<FlaggedVideoJobKind, VideoRunnerKind> = {
  match: "match",
  highlights: "highlights",
  skills: "skills",
  trial_analysis: "trialDay",
  trial_clips: "trialDay",
};

/** The kinds that cut clips (blurred MP4 outputs beside the result). */
export const CLIP_KINDS: readonly VideoJobKind[] = ["highlights", "trial_clips"];
export const isClipKind = (k: VideoJobKind) => CLIP_KINDS.includes(k);

/** The kinds that work on one match (the row keeps its match id; the rest keep none). */
export const MATCH_KINDS: readonly VideoJobKind[] = ["match", "highlights", "tracking"];

export const RESULT_NAME = "result.json";
/** The blur pass's face-blurred copy of the video, beside its result. */
export const BLURRED_NAME = "blurred.mp4";
/** A match's tracking file (with `trackingStore` in its spec), or a rewrite's new one (ADR 0080). */
export const TRACKING_NAME = "tracking.parquet";

/** A stored spec that asks for the tracking file (a match) or a rewrite (a tracking job). */
function writesTrackingFile(kind: VideoJobKind, workerSpec: unknown): boolean {
  if (typeof workerSpec !== "object" || workerSpec === null) return false;
  if (kind === "match") return "trackingStore" in workerSpec && workerSpec.trackingStore === true;
  if (kind === TRACKING_KIND) return "op" in workerSpec && workerSpec.op === "rewrite";
  return false;
}

/** A clip or reel id as the clip step names its file (`<id>.mp4`): a public id, nothing else. */
const CLIP_FILE_ID = /^[a-z]{2,5}_[0-9A-Za-z]{8,40}$/;

/** The clip and reel ids a clip job's stored spec names (an empty list for any other kind). */
export function clipFileIds(kind: VideoJobKind, workerSpec: unknown): string[] {
  if (!isClipKind(kind)) return [];
  const cut = (workerSpec as { cut?: { reels?: unknown } } | null)?.cut;
  const reels = Array.isArray(cut?.reels) ? (cut.reels as unknown[]) : [];
  const ids: string[] = [];
  for (const r of reels) {
    const reel = r as { reelId?: unknown; clips?: unknown };
    if (typeof reel.reelId === "string") ids.push(reel.reelId);
    for (const c of Array.isArray(reel.clips) ? (reel.clips as unknown[]) : []) {
      const id = (c as { clipId?: unknown }).clipId;
      if (typeof id === "string") ids.push(id);
    }
  }
  return [...new Set(ids.filter((id) => CLIP_FILE_ID.test(id)))];
}

/** The output names a job may write: the result, a clip job's own clips and reels, a blur's copy. */
export function allowedOutputNames(kind: VideoJobKind, workerSpec: unknown): Set<string> {
  if (kind === BLUR_KIND) return new Set([RESULT_NAME, BLURRED_NAME]);
  if (writesTrackingFile(kind, workerSpec)) return new Set([RESULT_NAME, TRACKING_NAME]);
  return new Set([RESULT_NAME, ...clipFileIds(kind, workerSpec).map((id) => `${id}.mp4`)]);
}

/**
 * Why a job's requested output names are refused, or null when every name is one the job may
 * write. At least one name; no name twice is needed (duplicates are folded).
 */
export function outputNamesRefusal(
  kind: VideoJobKind,
  workerSpec: unknown,
  names: readonly string[],
): string | null {
  if (!names.length) return "no output named";
  const allowed = allowedOutputNames(kind, workerSpec);
  const unknown = names.filter((n) => !allowed.has(n));
  return unknown.length ? `${unknown.length} output name(s) this job may not write` : null;
}

// --- metering per footage minute (G-5) ---------------------------------------------------------

/**
 * The meter's own rounding (`video.footage_minutes`, `ceil_minute_min10` in the pricing
 * catalogue): per job, whole minutes rounded up, at least 10 once any footage was analysed.
 */
export const FOOTAGE_MIN_MINUTES = 10;

export function ceilMinuteMin10(seconds: number | null | undefined): number {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!s) return 0;
  return Math.max(FOOTAGE_MIN_MINUTES, Math.ceil(s / 60));
}

/**
 * Which kinds a footage minute is metered for. A match and a trial day's analysis read new
 * footage; a highlight cut and a trial day's clips re-read footage already metered by its
 * analysis, and a skills clip counts in the short-video pool (skills-allowance.ts), so those are
 * metered 0 minutes here. Changing this table is the owner's pricing decision (D5), not code.
 */
export const FOOTAGE_METERED_KINDS: readonly VideoJobKind[] = ["match", "trial_analysis"];

/**
 * The footage minutes one job is metered for: integer, by the catalogue rule, for a metered kind
 * on a runner that costs something (the fake reads no footage and is never metered).
 */
export function footageMinutesFor(
  kind: VideoJobKind,
  runner: string,
  footageSeconds: number | null | undefined,
): number {
  if (runner === "fake" || !FOOTAGE_METERED_KINDS.includes(kind)) return 0;
  return ceilMinuteMin10(footageSeconds);
}

/** Footage seconds as stored: a whole, non-negative number (unknown = 0). */
export const footageSecondsOf = (durationS: number | null | undefined): number =>
  Math.max(0, Math.round(Number(durationS) || 0));
