// Academorix file contract:
// Purpose: the pure rules of the failed-analysis screen: how long the footage is in words, which version of the screen a match gets, and what it offers.
// Boundary: no React, no network; the server decides what is allowed (retry only a failed match with its video kept, at most three runs).
// Runtime: browser
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

/** The most runs a match may have (the server's MAX_ANALYSIS_ATTEMPTS). */
export const MAX_RUNS = 3;

/**
 * A length of footage as whole hours and minutes (at least one minute); null when unknown. The
 * screen words it in the member's language (console.video.fail.footage.*), never here.
 */
export function footageParts(seconds: number | null): { hours: number; minutes: number } | null {
  if (seconds == null || !(seconds > 0)) return null;
  const total = Math.max(1, Math.round(seconds / 60));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

export interface FailedChoice {
  /** The first failure, or a later one ("didn't finish again"). */
  variant: "first" | "again";
  /** The raw video is still kept, so another run is possible. */
  videoKept: boolean;
  /** Another run is allowed (kept video and fewer than MAX_RUNS runs). */
  canRetry: boolean;
  /** The main action: try again on the first failure, choose another video after that or once the video is gone. */
  primary: "retry" | "another";
}

/** What the failed screen offers for a match with `tries` runs. */
export function failedChoice(tries: number, videoState: string): FailedChoice {
  const videoKept = videoState === "stored";
  const canRetry = videoKept && tries < MAX_RUNS;
  const variant = tries >= 2 ? "again" : "first";
  return {
    variant,
    videoKept,
    canRetry,
    primary: canRetry && variant === "first" ? "retry" : "another",
  };
}
