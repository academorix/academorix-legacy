/** The streak counts the server answers (`GET /attendance/me/streak`, FA-12d, ACA-702). */
export interface TrainingStreakCounts {
  current: number;
  best: number;
}

/** The streak line's state: nothing to show, a running streak, or a reset with a best to beat. */
export type StreakTone = "none" | "running" | "reset";

/** Pure: which line the card shows. A zero streak with no best shows nothing. */
export function streakTone(s: TrainingStreakCounts): StreakTone {
  if (s.current > 0) return "running";
  return s.best > 0 ? "reset" : "none";
}
