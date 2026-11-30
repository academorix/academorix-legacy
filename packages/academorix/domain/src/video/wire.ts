/**
 * Shared words for a match under video analysis: statuses, stages and retention. The service
 * (`services/coaching/video-analysis`) and the apps read the same lists.
 */

/** A match's life: waiting for the coach's upload → analysed → coach review → approved. */
export const VIDEO_MATCH_STATUSES = [
  "awaiting_upload",
  "processing",
  "review",
  "approved",
  "failed",
] as const;
export type VideoMatchStatus = (typeof VIDEO_MATCH_STATUSES)[number];

/** The raw video itself: not uploaded yet, kept (private, signed access only), or purged. */
export const VIDEO_STATES = ["none", "stored", "purged"] as const;
export type VideoState = (typeof VIDEO_STATES)[number];

/** The worker's stages, in order (ADR 0041). */
export const VIDEO_STAGES = [
  "frames",
  "detect",
  "track",
  "identity",
  "pitch",
  "events",
  "metrics",
] as const;
export type VideoStage = (typeof VIDEO_STAGES)[number];

export const VIDEO_JOB_STATUSES = ["queued", "running", "succeeded", "failed"] as const;
export type VideoJobStatus = (typeof VIDEO_JOB_STATUSES)[number];

/** Raw video is purged this many days after upload (owner default, ADR 0041 rule 5). */
export const VIDEO_RAW_RETENTION_DAYS = 30;

/**
 * The largest recorded match a coach may upload (bytes): 8 GB (about 2 h at 1080p). The files
 * service's `size_bytes` is a 64-bit column since its migration 9; the upload path is built for
 * this size (64 MiB parts, at most 9000 of them).
 */
export const VIDEO_MAX_UPLOAD_BYTES = 8 * 1024 * 1024 * 1024;

/** Video types accepted for upload. */
export const VIDEO_UPLOAD_MIMES = ["video/mp4", "video/quicktime"] as const;

export type VideoMetricUnit = "m" | "km/h" | "count" | "min";

/**
 * How a metric is shown: the unit and decimals after converting (top speed in km/h). Labels come
 * from the apps' catalogs (`*.video.metric.<key>`); numbers are formatted with the locale there.
 */
export const VIDEO_METRIC_DISPLAY: Readonly<
  Record<string, { unit: VideoMetricUnit; factor: number; decimals: number }>
> = {
  distance_m: { unit: "m", factor: 1, decimals: 0 },
  high_speed_distance_m: { unit: "m", factor: 1, decimals: 0 },
  top_speed_mps: { unit: "km/h", factor: 3.6, decimals: 1 },
  sprints: { unit: "count", factor: 1, decimals: 0 },
  passes: { unit: "count", factor: 1, decimals: 0 },
  shots: { unit: "count", factor: 1, decimals: 0 },
  goals: { unit: "count", factor: 1, decimals: 0 },
  saves: { unit: "count", factor: 1, decimals: 0 },
  minutes_on_pitch: { unit: "min", factor: 1, decimals: 0 },
  involvements: { unit: "count", factor: 1, decimals: 0 },
  // Match data (ACA-2829): the per-period numbers that are not development readings.
  passes_received: { unit: "count", factor: 1, decimals: 0 },
  presses: { unit: "count", factor: 1, decimals: 0 },
};

/** A metric's display value (converted, rounded) and unit; unknown metrics pass through. */
export function videoMetricDisplay(
  metric: string,
  value: number,
): { value: number; unit: VideoMetricUnit; decimals: number } {
  const d = VIDEO_METRIC_DISPLAY[metric] ?? { unit: "count" as const, factor: 1, decimals: 1 };
  const p = 10 ** d.decimals;
  return { value: Math.round(value * d.factor * p) / p, unit: d.unit, decimals: d.decimals };
}
