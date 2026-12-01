// Academorix file contract:
// Purpose: absence streak function, part of the attendance module.
// Boundary: what absence-streak.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/*
 * Consecutive unexcused absences (2.61). Pure: the caller loads the team's confirmed registers
 * (newest first, up to and including the one just confirmed) and their marks.
 *
 *   - `absent` extends the streak; `present`, `late` and `excused` end it;
 *   - a register without a mark for the athlete (not on the roster then) is skipped.
 *
 * An alert fires when the streak *equals* the threshold, so a third, fourth … absence in the
 * same streak never fires again, and a reset followed by N more fires once more.
 */

export interface StreakMark {
  eventId: string;
  athleteId: string;
  status: string;
}

/** Trailing absence streak per athlete over `newestFirst` register ids. */
export function absenceStreaks(
  newestFirst: readonly string[],
  marks: readonly StreakMark[],
  athleteIds: readonly string[],
): Map<string, number> {
  const byKey = new Map(marks.map((m) => [`${m.eventId}|${m.athleteId}`, m.status]));
  const out = new Map<string, number>();
  for (const athleteId of athleteIds) {
    let n = 0;
    for (const eventId of newestFirst) {
      const status = byKey.get(`${eventId}|${athleteId}`);
      if (status === undefined) continue;
      if (status !== "absent") break;
      n++;
    }
    out.set(athleteId, n);
  }
  return out;
}

/** Athletes whose streak just reached `threshold` (fires once per streak). */
export function streaksToAlert(streaks: ReadonlyMap<string, number>, threshold: number): string[] {
  return [...streaks].filter(([, n]) => n === threshold).map(([id]) => id);
}

/** The `attendance.absenceAlertAfter` value, clamped to the registry's 2–10 (default 2). */
export function alertThreshold(v: unknown): number {
  const n = typeof v === "number" && Number.isInteger(v) ? v : 2;
  return Math.min(10, Math.max(2, n));
}
