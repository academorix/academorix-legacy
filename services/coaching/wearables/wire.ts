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
