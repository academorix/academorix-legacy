/**
 * Attendance analytics (M5, blueprint §13.5) — pure functions over "facts": one row per
 * athlete per confirmed register. Nothing here is stored; every figure is derived from
 * the registers and RSVPs, so a corrected register corrects every report.
 *
 * Definitions (the same everywhere — console, mobile, email digests):
 *   attended      present or late
 *   rate          attended / (marks − excused); excused never counts against anyone
 *   late rate     late / attended
 *   no-show       RSVP said "confirmed", register says absent
 *   RSVP kept     confirmed RSVPs that turned up / confirmed RSVPs
 *   walk-in       attended without a confirmed RSVP
 */
import type { Iso, IsoDate } from "../core/ids";
import type { AttendanceStatus, RsvpStatus } from "../scheduling/schedule";

export interface AttendanceFactRef {
  id: string;
  name: string;
}

export interface AttendanceFact {
  eventId: string;
  startsAt: Iso;
  team: AttendanceFactRef;
  branch: AttendanceFactRef;
  sportKey: string;
  /** Coaches assigned to the team when the report runs (head coach first). */
  coaches: readonly AttendanceFactRef[];
  athlete: AttendanceFactRef;
  rsvp: RsvpStatus | null;
  status: AttendanceStatus;
}

export interface AttendanceSummary {
  sessions: number;
  marks: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  /** 0–1, null when nothing countable was recorded. */
  rate: number | null;
  lateRate: number | null;
  noShows: number;
  /** 0–1 of confirmed RSVPs that didn't turn up. */
  noShowRate: number | null;
  rsvpConfirmed: number;
  rsvpKept: number;
  /** 0–1: confirmed RSVPs that turned up. */
  rsvpAccuracy: number | null;
  walkIns: number;
}

export const isAttended = (s: AttendanceStatus): boolean => s === "present" || s === "late";

const ratio = (n: number, d: number): number | null => (d > 0 ? n / d : null);

export function summariseAttendance(facts: readonly AttendanceFact[]): AttendanceSummary {
  const sessions = new Set<string>();
  let present = 0;
  let late = 0;
  let absent = 0;
  let excused = 0;
  let noShows = 0;
  let rsvpConfirmed = 0;
  let rsvpKept = 0;
  let walkIns = 0;
  for (const f of facts) {
    sessions.add(f.eventId);
    if (f.status === "present") present++;
    else if (f.status === "late") late++;
    else if (f.status === "absent") absent++;
    else excused++;
    const came = isAttended(f.status);
    if (f.rsvp === "confirmed") {
      rsvpConfirmed++;
      if (came) rsvpKept++;
      else if (f.status === "absent") noShows++;
    } else if (came) walkIns++;
  }
  const attended = present + late;
  return {
    sessions: sessions.size,
    marks: facts.length,
    present,
    late,
    absent,
    excused,
    rate: ratio(attended, attended + absent),
    lateRate: ratio(late, attended),
    noShows,
    noShowRate: ratio(noShows, rsvpConfirmed),
    rsvpConfirmed,
    rsvpKept,
    rsvpAccuracy: ratio(rsvpKept, rsvpConfirmed),
    walkIns,
  };
}

export type AttendanceDimension = "team" | "coach" | "athlete" | "branch" | "sport";

export const ATTENDANCE_DIMENSIONS: readonly { id: AttendanceDimension; label: string }[] = [
  { id: "team", label: "Team" },
  { id: "coach", label: "Coach" },
  { id: "athlete", label: "Athlete" },
  { id: "branch", label: "Branch" },
  { id: "sport", label: "Sport" },
];

export interface AttendanceGroupRow {
  key: string;
  label: string;
  summary: AttendanceSummary;
}

/**
 * One row per team / coach / athlete / branch / sport. A register counts once for each
 * coach of its team (a coach's figure is "the sessions I ran"). Sorted by rate, lowest
 * first — the rows that need a look come first; rows with no rate sink.
 */
export function groupAttendance(
  facts: readonly AttendanceFact[],
  by: AttendanceDimension,
  sportLabel: (key: string) => string = (k) => k,
): AttendanceGroupRow[] {
  const groups = new Map<string, { label: string; facts: AttendanceFact[] }>();
  const add = (key: string, label: string, f: AttendanceFact) => {
    const g = groups.get(key) ?? { label, facts: [] };
    g.facts.push(f);
    groups.set(key, g);
  };
  for (const f of facts) {
    if (by === "team") add(f.team.id, f.team.name, f);
    else if (by === "athlete") add(f.athlete.id, f.athlete.name, f);
    else if (by === "branch") add(f.branch.id, f.branch.name, f);
    else if (by === "sport") add(f.sportKey, sportLabel(f.sportKey), f);
    else for (const c of f.coaches) add(c.id, c.name, f);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, summary: summariseAttendance(g.facts) }))
    .sort(
      (a, b) => (a.summary.rate ?? 2) - (b.summary.rate ?? 2) || a.label.localeCompare(b.label),
    );
}

// --- time ---------------------------------------------------------------------------------

const DAY = 86_400_000;

/** Monday (UTC) of the week containing `at`, as `YYYY-MM-DD`. */
export function reportWeekStart(at: Iso | Date): IsoDate {
  const d = new Date(typeof at === "string" ? at : at.getTime());
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back))
    .toISOString()
    .slice(0, 10);
}

export interface AttendanceTrendPoint {
  weekStart: IsoDate;
  rate: number | null;
  marks: number;
}

/** A point for every week from `from` to `to` (inclusive); empty weeks have a null rate. */
export function attendanceTrend(
  facts: readonly AttendanceFact[],
  range: { from: IsoDate; to: IsoDate },
): AttendanceTrendPoint[] {
  const byWeek = new Map<string, AttendanceFact[]>();
  for (const f of facts) {
    const w = reportWeekStart(f.startsAt);
    const xs = byWeek.get(w) ?? [];
    xs.push(f);
    byWeek.set(w, xs);
  }
  const out: AttendanceTrendPoint[] = [];
  const end = Date.parse(`${range.to}T00:00:00Z`);
  for (
    let t = Date.parse(`${reportWeekStart(`${range.from}T12:00:00Z`)}T00:00:00Z`);
    t <= end;
    t += 7 * DAY
  ) {
    const w = new Date(t).toISOString().slice(0, 10);
    const s = summariseAttendance(byWeek.get(w) ?? []);
    out.push({ weekStart: w, rate: s.rate, marks: s.marks });
  }
  return out;
}

// --- streaks ------------------------------------------------------------------------------

export interface AttendanceStreaks {
  /** Sessions attended in a row, counting back from the latest. */
  current: number;
  longest: number;
  /** Sessions missed in a row, counting back from the latest (0 when the last was attended). */
  missedInARow: number;
}

/** Streaks over one athlete's facts. Excused sessions neither break nor extend a streak. */
export function attendanceStreaks(facts: readonly AttendanceFact[]): AttendanceStreaks {
  const xs = facts
    .filter((f) => f.status !== "excused")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  let longest = 0;
  let run = 0;
  for (const f of xs) {
    run = isAttended(f.status) ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let missed = 0;
  for (let i = xs.length - 1; i >= 0 && !isAttended(xs[i]!.status); i--) missed++;
  return { current: run, longest, missedInARow: missed };
}

// --- drop-out risk ------------------------------------------------------------------------

export type RiskLevel = "high" | "medium";

export type RiskSignal = "rate_drop" | "missed_in_a_row" | "no_shows" | "declines" | "low_rate";

export interface RiskReason {
  signal: RiskSignal;
  /** Plain words a coach can repeat to a parent: "Attendance fell 33% in 4 weeks (90% → 60%)". */
  text: string;
  weight: number;
}

export interface DropoutRisk {
  athlete: AttendanceFactRef;
  team: AttendanceFactRef | null;
  level: RiskLevel;
  score: number;
  reasons: readonly RiskReason[];
  recentRate: number | null;
  priorRate: number | null;
  lastAttendedAt: Iso | null;
}

export interface DropoutRiskOptions {
  /** Length of each comparison window. Default 28 days ("4 weeks"). */
  windowDays?: number;
  /** A relative fall at least this big is a signal. Default 0.25. */
  minRelativeDrop?: number;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Explainable drop-out risk for one athlete: compare the last window with the one
 * before it and look for the patterns coaches say come before a family leaves —
 * a falling rate, a run of misses, no-shows, repeated declines. Every point of the
 * score has a sentence. Null when nothing is worth flagging.
 */
export function dropoutRisk(
  facts: readonly AttendanceFact[],
  now: Date,
  options: DropoutRiskOptions = {},
): DropoutRisk | null {
  if (facts.length === 0) return null;
  const windowDays = options.windowDays ?? 28;
  const minDrop = options.minRelativeDrop ?? 0.25;
  const t = now.getTime();
  const w = windowDays * DAY;
  const weeks = Math.round(windowDays / 7);
  const inWin = (f: AttendanceFact, from: number, to: number) => {
    const s = Date.parse(f.startsAt);
    return s > from && s <= to;
  };
  const recent = facts.filter((f) => inWin(f, t - w, t));
  const prior = facts.filter((f) => inWin(f, t - 2 * w, t - w));
  const r = summariseAttendance(recent);
  const p = summariseAttendance(prior);
  const reasons: RiskReason[] = [];

  const priorCountable = p.present + p.late + p.absent;
  const recentCountable = r.present + r.late + r.absent;
  if (
    r.rate !== null &&
    p.rate !== null &&
    priorCountable >= 3 &&
    recentCountable >= 2 &&
    p.rate > 0
  ) {
    const rel = (p.rate - r.rate) / p.rate;
    if (rel >= minDrop)
      reasons.push({
        signal: "rate_drop",
        text: `Attendance fell ${pct(rel)} in ${weeks} weeks (${pct(p.rate)} → ${pct(r.rate)})`,
        weight: rel >= 0.5 ? 3 : 2,
      });
  }
  const streaks = attendanceStreaks(facts.filter((f) => Date.parse(f.startsAt) <= t));
  if (streaks.missedInARow >= 3)
    reasons.push({
      signal: "missed_in_a_row",
      text: `Missed the last ${streaks.missedInARow} sessions`,
      weight: streaks.missedInARow >= 5 ? 3 : 2,
    });
  if (r.noShows >= 2)
    reasons.push({
      signal: "no_shows",
      text: `${r.noShows} no-shows in ${weeks} weeks (said yes, didn't come)`,
      weight: 1,
    });
  const declines = recent.filter((f) => f.rsvp === "declined").length;
  if (declines >= 3)
    reasons.push({
      signal: "declines",
      text: `Declined ${declines} of the last ${recent.length} sessions`,
      weight: 1,
    });
  if (
    r.rate !== null &&
    recentCountable >= 3 &&
    r.rate < 0.5 &&
    !reasons.some((x) => x.signal === "rate_drop")
  )
    reasons.push({
      signal: "low_rate",
      text: `Attended ${pct(r.rate)} of sessions in the last ${weeks} weeks`,
      weight: 1,
    });

  if (reasons.length === 0) return null;
  const score = reasons.reduce((n, x) => n + x.weight, 0);
  const latest = [...facts].sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return {
    athlete: facts[0]!.athlete,
    team: latest[0]?.team ?? null,
    level: score >= 3 ? "high" : "medium",
    score,
    reasons: reasons.sort((a, b) => b.weight - a.weight),
    recentRate: r.rate,
    priorRate: p.rate,
    lastAttendedAt: latest.find((f) => isAttended(f.status))?.startsAt ?? null,
  };
}

/** The risk list: every flagged athlete, highest score first. */
export function dropoutRiskList(
  facts: readonly AttendanceFact[],
  now: Date,
  options?: DropoutRiskOptions,
): DropoutRisk[] {
  const byAthlete = new Map<string, AttendanceFact[]>();
  for (const f of facts) {
    const xs = byAthlete.get(f.athlete.id) ?? [];
    xs.push(f);
    byAthlete.set(f.athlete.id, xs);
  }
  const out: DropoutRisk[] = [];
  for (const xs of byAthlete.values()) {
    const risk = dropoutRisk(xs, now, options);
    if (risk) out.push(risk);
  }
  return out.sort((a, b) => b.score - a.score || a.athlete.name.localeCompare(b.athlete.name));
}
