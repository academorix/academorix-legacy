// Academorix file contract:
// Purpose: the pure rules an event edit must pass (kind, time, position, track), each answering a reason in words or null.
// Boundary: no Encore, no database; events-api.ts turns a reason into the refusal; the console mirrors the same checks before it asks (events-model.ts).
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import { VIDEO_EVENT_KINDS } from "@academorix/domain";

/** The kind is one of the shared list. */
export function kindReason(kind: unknown): string | null {
  return typeof kind === "string" && (VIDEO_EVENT_KINDS as readonly string[]).includes(kind)
    ? null
    : `kind must be one of ${VIDEO_EVENT_KINDS.join(", ")}`;
}

/** The largest time an event can hold (the column's 32-bit limit, about 24 days). */
export const MAX_EVENT_TIME_MS = 2_147_483_647;

/** The time is a whole number of milliseconds, 0 or more, and inside the video when its length is known. */
export function whenReason(durationS: number | null | undefined, tMs: unknown): string | null {
  if (typeof tMs !== "number" || !Number.isInteger(tMs) || tMs < 0)
    return "tMs must be a whole number of milliseconds, 0 or more";
  if (durationS != null && tMs > durationS * 1000) return "The time is after the end of the video";
  // `t_ms` is a 32-bit column: with no known length the time still has a ceiling.
  if (tMs > MAX_EVENT_TIME_MS) return "The time is after the end of the video";
  return null;
}

/** The position is a number of metres on the pitch (its size, when known). */
export function whereReason(
  v: unknown,
  axis: "xM" | "yM",
  pitchM: number | null | undefined,
): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return `${axis} must be a number of metres`;
  if (v < 0 || (pitchM != null && v > pitchM)) return "The position is outside the pitch";
  return null;
}

/** The track is text or null (a team-level event). */
export function trackShapeReason(trackId: unknown): string | null {
  return trackId === null || trackId === undefined || typeof trackId === "string"
    ? null
    : "trackId must be text or null";
}

/** Only a track of our side (never an opponent, a referee or an unknown one) may be named. */
export function trackIsOurs(trackId: string, ours: readonly { trackId: string }[]): boolean {
  return ours.some((t) => t.trackId === trackId);
}
