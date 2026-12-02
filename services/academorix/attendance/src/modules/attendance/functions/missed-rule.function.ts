// Academorix file contract:
// Purpose: missed rule function, part of the attendance module.
// Boundary: what missed-rule.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { absenceStreaks } from "./absence-streak.function";

/*
 * Missed sessions for Academorix AI (phase 4 coach `missed_sessions`), the pure part: per team,
 * the athletes whose trailing run of unexcused absences reaches a threshold. No Encore.
 */

export interface MissedAthleteWire {
  athleteId: string;
  teamId: string;
  /** Unexcused absences in a row, newest first. */
  streak: number;
  /** Unexcused absences in the window. */
  absences: number;
  /** The newest register the athlete missed. */
  lastMissedEventId: string | null;
}

/** Pure: per team, the athletes whose trailing streak reaches `minStreak` (newest first input). */
export function missedOf(
  registers: readonly { eventId: string; teamId: string }[],
  marks: readonly { eventId: string; athleteId: string; status: string }[],
  minStreak: number,
): MissedAthleteWire[] {
  const out: MissedAthleteWire[] = [];
  const teams = [...new Set(registers.map((r) => r.teamId))];
  for (const teamId of teams) {
    const order = registers.filter((r) => r.teamId === teamId).map((r) => r.eventId);
    const inTeam = new Set(order);
    const own = marks.filter((m) => inTeam.has(m.eventId));
    const athletes = [...new Set(own.map((m) => m.athleteId))];
    const streaks = absenceStreaks(order, own, athletes);
    for (const athleteId of athletes) {
      const streak = streaks.get(athleteId) ?? 0;
      if (streak < minStreak) continue;
      const missed = order.filter((e) =>
        own.some((m) => m.eventId === e && m.athleteId === athleteId && m.status === "absent"),
      );
      out.push({
        athleteId,
        teamId,
        streak,
        absences: missed.length,
        lastMissedEventId: missed[0] ?? null,
      });
    }
  }
  return out.sort((a, b) => b.streak - a.streak || b.absences - a.absences);
}
