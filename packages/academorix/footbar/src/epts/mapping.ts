/** Footbar session → Academorix `WearableMetrics` / activity (SI units kept). */
import type { WearableActivity, WearableMetrics } from "@academorix/domain";

import type { FootbarMatchType, FootbarSessionDetail } from "./schemas";

export const ACTIVITY_BY_MATCH_TYPE: Readonly<Record<FootbarMatchType, WearableActivity>> = {
  "11": "match",
  ss: "small_sided",
  tr: "training",
  ru: "running",
};

export const toActivity = (t: FootbarMatchType | null | undefined): WearableActivity =>
  t ? ACTIVITY_BY_MATCH_TYPE[t] : "training";

/** Game sessions carry EPTS game phases. */
export const isGameSession = (t: FootbarMatchType | null | undefined) => t === "11" || t === "ss";

export function toWearableMetrics(s: FootbarSessionDetail): WearableMetrics {
  const durationS = Math.max(
    0,
    Math.round((Date.parse(s.stop_date) - Date.parse(s.start_date)) / 1000),
  );
  const positive = (v: number | null) => (v !== null && v > 0 ? v : null);
  return {
    durationS,
    playingTimeS: s.playing_time,
    distanceM: s.distance ?? 0,
    hsrPlusM: s.hsr_plus,
    sprintCount: s.sprint_count,
    maxSprintSpeedMps: positive(s.sprint_speed),
    avgSprintSpeedMps: positive(s.avg_sprint_speed),
    accelerationS: positive(s.acceleration),
    runCount: s.run_count,
    stopAndGo: s.stop_and_go,
    shotCount: s.shot_count,
    maxShotSpeedMps: positive(s.shot_speed),
    avgShotSpeedMps: positive(s.avg_shot_speed),
    passCount: s.pass_count,
    activityPct: s.activity,
    // score_stars is only meaningful for matches
    rating: isGameSession(s.match_type) ? s.score_stars : null,
    splits: s.distance_5min.map((d) => ({
      startsAt: d.index,
      walkM: d.low,
      runM: d.normal,
      sprintM: d.high,
    })),
  };
}
