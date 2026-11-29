/*
 * Coach Today insights (spec 057 V.43, recommendations C1 and C3). Pure: the caller loads the
 * coach's own sessions and registers; nothing here decides who may see them.
 *
 *   C1 workload: sessions, hours and athlete places in the 7 days from today's midnight, against
 *      the average of the four 7-day blocks before it; flagged once planned hours pass 25.
 *   C3 at risk: an athlete who missed (unexcused `absent`) at least 2 of their last 3 recorded
 *      sessions. Only submitted or confirmed registers count; a register the athlete has no
 *      mark on (not on the roster then) is skipped.
 */
import type { Iso } from "../core/ids";

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** Planned hours a week above which the coach's workload is flagged (C1). */
export const WORKLOAD_LIMIT_HOURS = 25;
/** "Missed 2 of the last 3": the window and the misses that put an athlete at risk (C3). */
export const AT_RISK_WINDOW = 3;
export const AT_RISK_MISSES = 2;

export interface WorkloadSession {
  startsAt: Iso;
  endsAt: Iso;
  status: string;
  /** Athletes invited to the session (its RSVP total). */
  athletes: number;
}

export interface WeekLoad {
  sessions: number;
  /** One decimal. */
  hours: number;
  /** Athlete places: invited athletes summed over the week's sessions. */
  athletes: number;
}

export interface CoachWorkload {
  week: WeekLoad;
  /** Average of the four weeks before `week`. */
  average: WeekLoad;
  limitHours: number;
  overLimit: boolean;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

function load(sessions: readonly WorkloadSession[], from: number, to: number): WeekLoad {
  let n = 0;
  let ms = 0;
  let athletes = 0;
  for (const s of sessions) {
    const at = Date.parse(s.startsAt);
    if (s.status === "cancelled" || at < from || at >= to) continue;
    n++;
    ms += Math.max(0, Date.parse(s.endsAt) - at);
    athletes += s.athletes;
  }
  return { sessions: n, hours: round1(ms / 3_600_000), athletes };
}

/** C1 — this week's planned load against the previous four weeks. `todayStart` is local midnight. */
export function coachWorkload(
  sessions: readonly WorkloadSession[],
  todayStart: number,
  limitHours = WORKLOAD_LIMIT_HOURS,
): CoachWorkload {
  const week = load(sessions, todayStart, todayStart + WEEK_MS);
  const past = [1, 2, 3, 4].map((i) =>
    load(sessions, todayStart - i * WEEK_MS, todayStart - (i - 1) * WEEK_MS),
  );
  const avg = (k: keyof WeekLoad) => round1(past.reduce((n, w) => n + w[k], 0) / past.length);
  return {
    week,
    average: { sessions: avg("sessions"), hours: avg("hours"), athletes: avg("athletes") },
    limitHours,
    overLimit: week.hours > limitHours,
  };
}

export interface RiskRegister {
  eventId: string;
  teamId: string;
  startsAt: Iso;
  state: string;
  marks: readonly { athleteId: string; status: string }[];
}

export interface AtRisk {
  athleteId: string;
  /** The team of the athlete's most recent counted session. */
  teamId: string;
  missed: number;
  of: number;
  /** Start of the athlete's last session marked present or late inside the window, if any. */
  lastAttendedAt: Iso | null;
}

/** C3 — athletes who missed `misses` of their last `window` recorded sessions, most misses first. */
export function attendanceAtRisk(
  registers: readonly RiskRegister[],
  window = AT_RISK_WINDOW,
  misses = AT_RISK_MISSES,
): AtRisk[] {
  const counted = registers
    .filter((r) => r.state === "submitted" || r.state === "confirmed")
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
  const recent = new Map<string, { teamId: string; startsAt: Iso; status: string }[]>();
  for (const r of counted)
    for (const m of r.marks) {
      const list = recent.get(m.athleteId) ?? [];
      if (list.length < window)
        list.push({ teamId: r.teamId, startsAt: r.startsAt, status: m.status });
      recent.set(m.athleteId, list);
    }
  const out: AtRisk[] = [];
  for (const [athleteId, list] of recent) {
    const missed = list.filter((x) => x.status === "absent").length;
    if (missed < misses) continue;
    const attended = list.find((x) => x.status === "present" || x.status === "late");
    out.push({
      athleteId,
      teamId: list[0]!.teamId,
      missed,
      of: list.length,
      lastAttendedAt: attended?.startsAt ?? null,
    });
  }
  return out.sort((a, b) => b.missed - a.missed || a.athleteId.localeCompare(b.athleteId));
}
