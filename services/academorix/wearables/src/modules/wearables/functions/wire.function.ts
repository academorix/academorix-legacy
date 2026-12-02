// Academorix file contract:
// Purpose: Wire shapes for wearables' endpoints — plain strings only (no branded `Id<K>` template types.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

/*
 * Wire shapes for wearables' endpoints — plain strings only (no branded `Id<K>` template types:
 * Encore parses these statically). They mirror @academorix/domain's SessionMatch / WearableMetrics.
 */

export type SessionMatchWire =
  | { kind: "event"; eventId: string; eventKind: string; teamId: string; overlap: number }
  | { kind: "own_training" };

export interface WearableMetricsWire {
  durationS: number;
  playingTimeS: number | null;
  distanceM: number;
  hsrPlusM: number | null;
  sprintCount: number;
  maxSprintSpeedMps: number | null;
  avgSprintSpeedMps: number | null;
  accelerationS: number | null;
  runCount: number | null;
  stopAndGo: number | null;
  shotCount: number;
  maxShotSpeedMps: number | null;
  avgShotSpeedMps: number | null;
  passCount: number;
  activityPct: number | null;
  rating: number | null;
  splits: { startsAt: string; walkM: number; runM: number; sprintM: number }[];
}
