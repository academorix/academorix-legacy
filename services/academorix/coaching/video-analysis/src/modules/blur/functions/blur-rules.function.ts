// Academorix file contract:
// Purpose: the Doha face-blur pass's rules (ADR 0073 phase B, owner ruling 28 Nov 2026): the versioned blur parameters and their hash, the blur job's worker spec, what a blur result must say, when a blur may be reused, and the server's refusal of a GPU job whose blurred copy is missing, not ready, of another file, of an old version or expired.
// Boundary: pure functions over rows the service read; no Encore, no database, no network; never a URL, an object key, a box or a face.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import { createHash } from "node:crypto";

import { QUEUE_ALLOWANCE_S } from "../../match_analysis/functions/batch-plan.function";

/*
 * No GPU job outside Doha reads an original. Before a GPU job ("cloudrun-gpu") may start, a CPU
 * job in Doha (kind `blur`, blur.ts) reads the original (`raw/`) and writes a face-blurred copy
 * (`blurred.mp4`, in its `derived/` outputs): the head area of every person the detector finds is
 * blurred, audio is dropped. The GPU job's signed start (batch-runner.ts) is refused unless
 * `gpuBlurRefusal` answers null for its blur, and the only URL it is ever given is of that copy.
 *
 * Versioning: the parameters live here under a version. The worker keeps the same table
 * (worker/face_blur.py) and refuses a version it doesn't know, or parameters whose hash differs from
 * its own, so the service and the worker can never disagree silently about how a video was blurred.
 * Changing a parameter means a new version; a blur of an older version is never reused or read by a
 * GPU job (the next GPU job blurs again).
 */

/** The parameters of one blur version (mirrored in worker/face_blur.py BLUR_VERSIONS). */
export interface BlurParams {
  /** What is blurred: the head area of every person box (the top share of the box). */
  mode: "head";
  /** The share of a person box's height, from its top, that counts as the head area. */
  headShare: number;
  /** Padding around the head area, as a share of its width and height. */
  padRatio: number;
  /** The detector's lowest score that still counts as a person (low: over-blur rather than miss). */
  minScore: number;
  /** How often the detector looks (ms of video); boxes are held until the next look. */
  sampleMs: number;
  /** How long a box stays blurred after the look that found it (ms), covering movement. */
  holdMs: number;
  /**
   * The smallest mosaic block (pixels): the head area is cut into blocks of their mean colour, never
   * more than four blocks across its longer side. Irreversible.
   */
  blockPx: number;
  /** Audio is always dropped (voices and names on the touchline can identify a child). */
  audio: "drop";
}

/** The blur version every new blur uses. */
export const BLUR_VERSION = "face-blur-1";

/** The parameters of `face-blur-1`, the current version. */
const FACE_BLUR_1: BlurParams = {
  mode: "head",
  headShare: 0.32,
  padRatio: 0.25,
  minScore: 0.2,
  sampleMs: 200,
  holdMs: 400,
  blockPx: 12,
  audio: "drop",
};

/** Every blur version the service knows (only the current one is ever started or read). */
export const BLUR_VERSIONS: Readonly<Record<string, BlurParams>> = {
  [BLUR_VERSION]: FACE_BLUR_1,
};

/** A plain JSON object (not null, not an array): a type guard, so no value is cast. */
export const isJsonObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Code-unit order, the same order as `Array.prototype.sort()` and Python's `sorted`. */
const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  a < b ? -1 : a > b ? 1 : 0;

/** JSON with every object's keys sorted, no spaces: the same text Python's `sort_keys` writes. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (isJsonObject(v)) {
    const entries: [string, unknown][] = Object.entries(v);
    return `{${entries
      .sort(byKey)
      .map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** SHA-256 (hex) of a version's parameters, as canonical JSON. */
export const blurParamsSha256 = (params: BlurParams): string =>
  createHash("sha256").update(canonicalJson(params)).digest("hex");

/** The current version's parameters and their hash. */
export const CURRENT_BLUR_PARAMS: BlurParams = FACE_BLUR_1;
export const CURRENT_BLUR_PARAMS_SHA256 = blurParamsSha256(CURRENT_BLUR_PARAMS);

/**
 * How long a blurred copy is usable after its job finished: 20 hours, under the bucket's 1-day
 * lifecycle on `derived/`, so a GPU job is never pointed at a copy the bucket already removed.
 */
export const BLUR_TTL_MS = 20 * 3600_000;
/** A copy is reused only while a GPU job could still wait its whole queue allowance on it. */
export const BLUR_REUSE_MARGIN_MS = QUEUE_ALLOWANCE_S * 1000;

/** What a blur job's worker gets at its signed start: the version, its parameters and their hash. */
export function blurWorkerSpec(): Record<string, unknown> {
  return {
    blur: {
      version: BLUR_VERSION,
      params: { ...CURRENT_BLUR_PARAMS },
      paramsSha256: CURRENT_BLUR_PARAMS_SHA256,
    },
  };
}

/** What a succeeded blur pass reports (counts and hashes only). */
export interface BlurOutcome {
  sizeBytes: number;
  sha256: string;
  durationMs: number;
  regionsBlurred: number;
}

const BLUR_RESULT_KEYS = [
  "version",
  "paramsSha256",
  "sizeBytes",
  "sha256",
  "durationMs",
  "regionsBlurred",
].sort();
const RESULT_KEYS = new Set(["schemaVersion", "blur", "gpuSeconds", "runner"]);
const wholeNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/**
 * A blur job's result, checked: schema 1, the version and parameter hash the job was started with,
 * whole non-negative counts, a SHA-256, a non-empty copy, and nothing else (no box, no position, no
 * frame: an unknown key refuses the whole result). The outcome, or null for `invalid_result`.
 */
export function parseBlurResult(
  result: Record<string, unknown>,
  started: { version: string; paramsSha256: string },
): BlurOutcome | null {
  if (result.schemaVersion !== 1) return null;
  if (Object.keys(result).some((k) => !RESULT_KEYS.has(k))) return null;
  const r = result.blur;
  if (!isJsonObject(r)) return null;
  if (Object.keys(r).sort().join(",") !== BLUR_RESULT_KEYS.join(",")) return null;
  if (r.version !== started.version || r.paramsSha256 !== started.paramsSha256) return null;
  if (!wholeNumber(r.sizeBytes) || r.sizeBytes === 0) return null;
  if (!wholeNumber(r.durationMs) || !wholeNumber(r.regionsBlurred)) return null;
  if (typeof r.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.sha256)) return null;
  return {
    sizeBytes: r.sizeBytes,
    sha256: r.sha256,
    durationMs: r.durationMs,
    regionsBlurred: r.regionsBlurred,
  };
}

/** The facts of a blur the rules look at (a `video_blurs` row; a missing value reads as none). */
export interface BlurFacts {
  status: string;
  fileId: string;
  blurVersion: string;
  paramsSha256: string;
  jobId?: string | null;
  jobAttempt?: number | null;
  expiresAt?: Date | null;
  deletedAt?: Date | null;
}

/** Why a GPU job may not read this blur (the job then fails `blur_unavailable`). */
export type GpuBlurRefusal =
  | "blur_missing"
  | "blur_not_ready"
  | "blur_other_file"
  | "blur_version_stale"
  | "blur_expired";

/** The error code a GPU job fails with when its blur is refused. */
export const BLUR_UNAVAILABLE = "blur_unavailable";

const isCurrent = (b: Pick<BlurFacts, "blurVersion" | "paramsSha256">) =>
  b.blurVersion === BLUR_VERSION && b.paramsSha256 === CURRENT_BLUR_PARAMS_SHA256;

/**
 * The server's check at a GPU job's signed start: null only for a blur that succeeded, of the
 * current version and parameters, of exactly the file this job reads, with its copy's attempt
 * recorded, not removed and not expired. Anything else is a refusal: no GPU job ever starts on the
 * original or on a copy the rules can't vouch for.
 */
export function gpuBlurRefusal(
  blur: BlurFacts | null,
  inputFileId: string,
  now: Date,
): GpuBlurRefusal | null {
  if (!blur) return "blur_missing";
  if (blur.deletedAt) return "blur_expired";
  if (blur.status !== "succeeded" || !blur.jobId || !blur.jobAttempt) return "blur_not_ready";
  if (blur.fileId !== inputFileId) return "blur_other_file";
  if (!isCurrent(blur)) return "blur_version_stale";
  if (!blur.expiresAt || blur.expiresAt.getTime() <= now.getTime()) return "blur_expired";
  return null;
}

/**
 * Whether a new GPU job may wait on this blur instead of starting another: the same file, the
 * current version, not removed, and either still running or succeeded with its copy usable for the
 * GPU job's whole queue allowance.
 */
export function reusableBlur(blur: BlurFacts, fileId: string, now: Date): boolean {
  if (blur.deletedAt || blur.fileId !== fileId || !isCurrent(blur)) return false;
  if (blur.status === "queued" || blur.status === "running") return true;
  if (blur.status !== "succeeded" || !blur.expiresAt) return false;
  return blur.expiresAt.getTime() > now.getTime() + BLUR_REUSE_MARGIN_MS;
}

/**
 * Whether a held GPU job may be released at all: its worker spec was stored. A match's GPU job
 * row is created first and its spec stored right after (pipeline.ts `recordHeld`); a blur that
 * finishes in between must not run the job on an empty spec, so `settleHeldGpuJobs` (blur.ts)
 * leaves such a job held until the spec is there (the poll comes back to it).
 */
export const heldSpecRecorded = (j: { workerSpec?: Record<string, unknown> | null }): boolean =>
  j.workerSpec !== null && j.workerSpec !== undefined;

/**
 * How long a held GPU job may wait for its spec. `recordHeld` stores it right after the row (a
 * second at most); a row still without one an hour later lost its request half way (a crash, a
 * deploy) and will never get one: the poll fails it `held_spec_missing` and gives its videos back
 * instead of leaving it to the day-long deadline.
 */
export const HELD_SPEC_WAIT_MS = 60 * 60_000;
export const HELD_SPEC_MISSING = "held_spec_missing";

/** A held job with no stored spec, older than `HELD_SPEC_WAIT_MS`: failed by the poll. */
export const heldSpecOverdue = (
  j: { workerSpec?: Record<string, unknown> | null; createdAt: Date },
  now: Date,
): boolean => !heldSpecRecorded(j) && now.getTime() - j.createdAt.getTime() > HELD_SPEC_WAIT_MS;

/** Whether a GPU job on this blur runs now (its copy is ready) or is held until it is. */
export const blurReady = (b: Pick<BlurFacts, "status">): boolean => b.status === "succeeded";

/** When a copy made now stops being usable. */
export const blurExpiry = (finishedAt: Date): Date => new Date(finishedAt.getTime() + BLUR_TTL_MS);
