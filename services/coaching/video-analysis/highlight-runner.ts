import type { HighlightJobSpecV1 } from "@academorix/domain";
import { APIError } from "encore.dev/api";

import { RUNNER_NOT_CONFIGURED } from "./runner";
import { cloudRunRefusal } from "./runner-choice";

/*
 * The clip step seam (video.highlights). GPU and ffmpeg work runs outside Encore: the service
 * hands a `HighlightJobSpecV1` (reels, clip windows, the tracks to keep; never an athlete id, a
 * name or a URL) to a runner and gets a `HighlightResultV1` back, checked by
 * `checkHighlightResult` before anything is stored.
 *
 * - `LocalFakeClipRunner` is the only runner that runs: it answers at once with a result that
 *   blurs every track not on the keep list and tiny placeholder MP4 bytes (no pixels of anyone),
 *   so cutting, storing, approval, delivery and withdrawal run end to end without a GPU or video.
 * - `BatchClipRunner` is the seam for the Python clip step (`workers/video-analysis/worker/clips.py`,
 *   ffmpeg via subprocess) on AWS Batch in me-central-1, writing the blurred clips into the private
 *   bucket. It refuses until the video DPIA is signed.
 *
 * The runner is its own flag's value (ADR 0073, runner-choice.ts): `video.highlights.runner` for
 * match reels, `video.trialDay.runner` for a trial day's clips; "fake" everywhere. "cloudrun" is
 * refused unless the server read the video privacy assessment as signed (and while no Cloud Run
 * job is wired).
 */

export interface ClipRunOutcome {
  /** The clip step's result (validated by the caller, never trusted). */
  result: unknown;
  /** The fake's bytes per clip / reel id; a batch run leaves its files in the private bucket. */
  files: ReadonlyMap<string, Buffer>;
}

export interface HighlightClipRunner {
  readonly name: "fake" | "batch";
  run(spec: HighlightJobSpecV1, ctx: { trackIds: readonly string[] }): Promise<ClipRunOutcome>;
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
 * The clip runner for the kind's flag value (`highlights` or `trialDay`). Only "fake" runs; "cloudrun"
 * is refused without a signed video privacy assessment (`assessmentSigned`, read by the server).
 */
export function clipRunnerFor(
  value: string,
  opts: { assessmentSigned?: boolean; kind?: "highlights" | "trialDay" } = {},
): HighlightClipRunner {
  if (override) return override;
  const v = value.trim();
  const cloud = cloudRunRefusal({
    kind: opts.kind ?? "highlights",
    value: v,
    assessmentSigned: opts.assessmentSigned ?? false,
  });
  if (cloud) throw APIError.failedPrecondition(cloud);
  if (v === "fake") return new LocalFakeClipRunner();
  throw APIError.failedPrecondition(
    `Highlight clip runner "${v.slice(0, 20)}" is ${RUNNER_NOT_CONFIGURED}`,
  );
}
