import type { HighlightJobSpecV1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import {
  VIDEO_ALLOWANCE_MISSING,
  videoAllowanceRegistered,
} from "../../match_analysis/services/allowance.service";
import {
  cloudRunnerOf,
  cloudRunSelection,
  type CloudRunRuntime,
} from "../../cloudrun/services/cloudrun-config.service";
import { CloudRunJobRunner } from "../../cloudrun/services/cloudrun-runner.service";
import { submitCloudRunKindJob } from "../../kind/services/kind-jobs.service";
import { RUNNER_NOT_CONFIGURED } from "../../match_analysis/services/runner.service";
import {
  cloudRunRefusal,
  isCloudRunRunner,
} from "../../match_analysis/functions/runner-choice.function";

/*
 * The clip step seam (video.highlights). GPU and ffmpeg work runs outside Encore: the service
 * hands a `HighlightJobSpecV1` (reels, clip windows, the tracks to keep; never an athlete id, a
 * name or a URL) to a runner and gets a `HighlightResultV1` back, checked by
 * `checkHighlightResult` before anything is stored.
 *
 * - `LocalFakeClipRunner` is the only runner that runs: it answers at once with a result that
 *   blurs every track not on the keep list and tiny placeholder MP4 bytes (no pixels of anyone),
 *   so cutting, storing, approval, delivery and withdrawal run end to end without a GPU or video.
 * - `CloudRunClipRunner` ("cloudrun", ADR 0073 decision 13): the clip step on the Doha CPU job.
 *   It submits one job (kind-jobs.ts; kind `highlights` or `trial_clips`) and answers at once
 *   `{ submitted }`: the reels or assessments stay `cutting`. The worker re-runs the analysis that
 *   made the tracks to find every person's box (refusing when its tracks differ from the stored
 *   ones), cuts and blurs with ffmpeg (`worker/clips.py`), writes one MP4 per clip and reel into
 *   the job's own prefix of the Doha bucket and the result; the service copies each file into its
 *   slot when the result is loaded (kind-loaders.ts).
 * - `BatchClipRunner` is the superseded AWS Batch seam (ADR 0045); it refuses everywhere.
 *
 * The runner is its own flag's value (ADR 0073, runner-choice.ts): `video.highlights.runner` for
 * match reels, `video.trialDay.runner` for a trial day's clips; "fake" everywhere. "cloudrun" is
 * refused unless the server read the video privacy assessment as signed, this environment has its
 * Cloud Run job, and a Video Analytics allowance is registered.
 */

export interface ClipRunOutcome {
  /** The clip step's result (validated by the caller, never trusted). */
  result: unknown;
  /** The fake's bytes per clip / reel id; a batch run leaves its files in the private bucket. */
  files: ReadonlyMap<string, Buffer>;
}

/** A remote runner took the cut: its result comes back through the job (kind-loaders.ts). */
export interface ClipSubmitted {
  submitted: true;
  jobId: string;
}

/** What a remote runner needs to submit a cut: who, for what, and how the worker finds the boxes. */
export interface ClipJobContext {
  a: AuthData & { tenantID: string };
  kind: "highlights" | "trial_clips";
  /** The first reel (a highlight cut) or the first assessment (a trial day's clips). */
  ownerId: string;
  /** The match a highlight cut reads; null for a trial day. */
  matchId: string | null;
  /** The trial session a trial day's clips read (the worker's input). */
  sessionId?: string;
  footageS: number | null;
  /** The analysis spec of the run that made the tracks (re-run by the worker to find the boxes). */
  analysis: Record<string, unknown>;
  /**
   * The tracks that run found: the re-run must find exactly these ids (and, where given, each one's
   * average pitch position), else it refuses with `tracks_mismatch`.
   */
  expectTracks: { trackId: string; avgXM?: number; avgYM?: number }[];
}

export interface ClipRunContext {
  trackIds: readonly string[];
  /** Set for a remote runner only (the CPU job). */
  job?: ClipJobContext;
}

export interface HighlightClipRunner {
  readonly name: "fake" | "batch" | "cloudrun" | "cloudrun-gpu";
  run(spec: HighlightJobSpecV1, ctx: ClipRunContext): Promise<ClipRunOutcome | ClipSubmitted>;
}

/** A recognisable MP4 header with no picture: the fake's placeholder for a clip or reel. */
export function placeholderMp4(label: string): Buffer {
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31,
  ]);
  return Buffer.concat([ftyp, Buffer.from(`academorix-fake-highlight:${label}`, "utf8")]);
}

export class LocalFakeClipRunner implements HighlightClipRunner {
  readonly name = "fake" as const;
  run(spec: HighlightJobSpecV1, ctx: { trackIds: readonly string[] }): Promise<ClipRunOutcome> {
    const files = new Map<string, Buffer>();
    const reels = spec.reels.map((r) => {
      const keep = new Set(r.keepTrackIds);
      const clips = r.clips.map((c) => {
        const bytes = placeholderMp4(c.clipId);
        files.set(c.clipId, bytes);
        return {
          clipId: c.clipId,
          durationMs: c.endMs - c.startMs,
          sizeBytes: bytes.length,
          // The fake sees every track of the match in every clip: all but the kept are blurred.
          blurredTrackIds: ctx.trackIds.filter((t) => !keep.has(t)),
          unblurredTrackIds: [...keep],
          untrackedBlurred: 0,
          wholePictureBlurs: 0,
        };
      });
      const reel = placeholderMp4(r.reelId);
      files.set(r.reelId, reel);
      return {
        reelId: r.reelId,
        durationMs: clips.reduce((n, c) => n + c.durationMs, 0),
        sizeBytes: reel.length,
        clips,
      };
    });
    const seconds = reels.reduce((n, r) => n + r.durationMs, 0) / 1000;
    return Promise.resolve({
      result: {
        schemaVersion: 1,
        runner: "fake",
        // Planning figure: decode + detect + blur + encode ≈ 2 GPU seconds per clip second.
        gpuSeconds: Math.max(1, Math.round(seconds * 2)),
        reels,
      },
      files,
    });
  }
}

export class CloudRunClipRunner implements HighlightClipRunner {
  /** "cloudrun" (the Doha CPU job) or "cloudrun-gpu" (the EU GPU job), from the job's region. */
  readonly name: "cloudrun" | "cloudrun-gpu";

  constructor(
    private readonly rt: CloudRunRuntime,
    private readonly fallback: CloudRunRuntime | null = null,
  ) {
    this.name = cloudRunnerOf(rt);
  }

  async run(spec: HighlightJobSpecV1, ctx: ClipRunContext): Promise<ClipSubmitted> {
    const job = ctx.job;
    if (!job) throw APIError.internal("the CPU job's clip step needs its job context");
    const jobId = await submitCloudRunKindJob(
      job.a,
      {
        kind: job.kind,
        ownerId: job.ownerId,
        matchId: job.matchId,
        footageS: job.footageS,
        // Served to the worker at its signed start: clip windows, track ids to keep, sizes and
        // rates; never an athlete id, a name or a URL.
        workerSpec: {
          cut: spec,
          analysis: job.analysis,
          expectTracks: job.expectTracks,
          ...(job.sessionId ? { sessionId: job.sessionId } : {}),
        },
      },
      this.rt,
      new CloudRunJobRunner(this.rt, this.fallback),
    );
    return { submitted: true, jobId };
  }
}

export class BatchClipRunner implements HighlightClipRunner {
  readonly name = "batch" as const;
  run(): Promise<ClipRunOutcome> {
    return Promise.reject(
      APIError.failedPrecondition(`Highlight clip runner ${RUNNER_NOT_CONFIGURED}`),
    );
  }
}

let override: HighlightClipRunner | null = null;
/** Tests swap the runner (one that leaves an unconfirmed player visible, one that fails). */
export const _setClipRunner = (r: HighlightClipRunner | null): void => {
  override = r;
};

/**
 * The clip runner for the kind's flag value (`highlights` or `trialDay`): "fake", or "cloudrun"
 * with a signed video privacy assessment (`assessmentSigned`, read by the server), this
 * environment's Cloud Run job and a registered allowance; "cloudrun-gpu" the same with the transfer
 * assessment (`gpuTransferAssessed`) and the GPU job. Anything else is refused up front.
 */
export function clipRunnerFor(
  value: string,
  opts: {
    assessmentSigned?: boolean;
    gpuTransferAssessed?: boolean;
    usFallback?: boolean;
    kind?: "highlights" | "trialDay";
    /** Tests: the Cloud Run runtime to use (else this environment's). */
    cloudRun?: CloudRunRuntime | null;
  } = {},
): HighlightClipRunner {
  if (override) return override;
  const v = value.trim();
  // The runtime is read only when a Cloud Run runner is asked for.
  const sel = !isCloudRunRunner(v)
    ? null
    : opts.cloudRun !== undefined
      ? { primary: opts.cloudRun, fallback: null }
      : cloudRunSelection(v, opts.usFallback ?? false);
  const cloud = cloudRunRefusal(
    {
      kind: opts.kind ?? "highlights",
      value: v,
      assessmentSigned: opts.assessmentSigned ?? false,
      gpuTransferAssessed: opts.gpuTransferAssessed ?? false,
    },
    !!sel?.primary,
  );
  if (cloud) throw APIError.failedPrecondition(cloud);
  if (sel?.primary) {
    // Compute time costs money: no allowance wired, no job (allowance.ts, fail closed).
    if (!videoAllowanceRegistered()) throw APIError.failedPrecondition(VIDEO_ALLOWANCE_MISSING);
    return new CloudRunClipRunner(sel.primary, sel.fallback);
  }
  if (v === "fake") return new LocalFakeClipRunner();
  throw APIError.failedPrecondition(
    `Highlight clip runner "${v.slice(0, 20)}" is ${RUNNER_NOT_CONFIGURED}`,
  );
}
