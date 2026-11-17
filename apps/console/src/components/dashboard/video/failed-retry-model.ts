// Academorix file contract:
// Purpose: the pure rules of the failed-analysis screen: how long the footage is in words, which version of the screen a match gets, and what it offers.
// Boundary: no React, no network; the server decides what is allowed (retry only a failed match with its video kept, at most three runs).
// Runtime: browser
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

/** The most runs a match may have (the server's MAX_ANALYSIS_ATTEMPTS). */
export const MAX_RUNS = 3;

/** "1 h 02 min", "48 min", "2 h" for a length of footage; null when unknown. */
export function footageWords(seconds: number | null): string | null {
  if (seconds == null || !(seconds > 0)) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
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
