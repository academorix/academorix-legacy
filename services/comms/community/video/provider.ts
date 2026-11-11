/*
 * The video provider interface (ADR 0034): clips on posts, live streams and their replays. No
 * real provider is wired — the owner chooses one (shortlist: AWS IVS, Mux, Cloudflare Stream).
 * The database keeps the provider's references only; a stream key never leaves this module.
 */

export type VideoAssetStatus = "processing" | "ready" | "failed";

export interface VideoUpload {
  /** The provider's asset reference, stored on the post. */
  assetRef: string;
  /** Where the device uploads the clip directly (single use, short-lived). */
  uploadUrl: string;
  expiresAt: string;
}

export interface VideoAsset {
  status: VideoAssetStatus;
  durationSeconds: number | null;
}

export interface VideoPlayback {
  /** A playback URL that works for this member only, until `expiresAt` (≤ 1 hour). */
  url: string;
  expiresAt: string;
}

export interface VideoStream {
  /** The provider's stream reference, stored on the live session. */
  streamRef: string;
  /** Where the broadcaster's device sends video. Returned once, to the starter only. */
  ingestUrl: string;
  /** The stream key for the broadcaster's device. Returned once; never stored, logged or audited. */
  streamKey: string;
}

export interface VideoProvider {
  /** The key stored on rows (`fake`, later `ivs` / `mux` / `cloudflare`). */
  readonly key: string;
  createUpload(input: { tenantId: string; maxSeconds: number }): Promise<VideoUpload>;
  asset(assetRef: string): Promise<VideoAsset>;
  playback(input: { ref: string; userId: string; ttlSeconds: number }): Promise<VideoPlayback>;
  deleteAsset(assetRef: string): Promise<void>;
  createStream(input: { tenantId: string; liveId: string }): Promise<VideoStream>;
  /** Ends the stream; the replay's asset reference when the provider recorded one. */
  endStream(streamRef: string): Promise<{ replayAssetRef: string | null }>;
}
