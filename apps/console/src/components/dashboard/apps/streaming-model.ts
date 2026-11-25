/*
 * Live streaming app page: pure rules. The server answers one thing about video for the
 * academy (`communityHome`: a provider is configured, what is still missing, where the caller
 * may go live); this turns it into one state word. Nothing here is invented client-side.
 */

export type StreamingState = "off" | "paused" | "ready";

export interface StreamingInput {
  video: boolean;
  paused: readonly string[];
  livePaths: readonly string[];
}

/** off = no provider; paused = provider set but the academy still has gaps; ready otherwise. */
export function streamingState(input: StreamingInput): StreamingState {
  if (!input.video) return "off";
  if (input.paused.length > 0) return "paused";
  return "ready";
}

/** Whether the caller may start a stream from here (the server's `livePaths`, never recomputed). */
export function canGoLive(input: StreamingInput): boolean {
  return streamingState(input) === "ready" && input.livePaths.length > 0;
}
