/*
 * Season plan model (board R1-89): weeks across a season, phases as bands, the coach's planned
 * sessions placed per week, and a load figure per week. Pure; no React, no network.
 *
 * Phases are derived on the client from the season dates (no server field holds them): the first
 * ~15% of the weeks are pre-season, the last ~10% transition, the rest competition. Load is
 * Σ(block minutes × block intensity 1–5) taken from each plan's blocks (`planTotals`).
 */

import { academyToday, getAcademyZone } from "../dashboard/datetime.ts";

export type SeasonPhase = "pre_season" | "competition" | "transition";

export interface SeasonWeek {
  index: number;
  /** Monday of the week, `YYYY-MM-DD`. */
  startsOn: string;
  phase: SeasonPhase;
}

export interface PlacedPlan {
  planId: string;
  title: string;
  /** ISO time of the attached session. */
  startsAt: string;
  minutes: number;
  /** Σ minutes × intensity, from the plan's blocks. */
  load: number;
}

/** The slice of a plan summary the season needs (the list answer carries it; no per-plan read). */
export interface SeasonPlanSummary {
  id: string;
  title: string;
  minutes: number;
  startsAt: string | null;
  load: number | null;
}

/** Plans with a session attached, placed by their summary's `startsAt` and `load`. */
export function placedFromSummaries(plans: readonly SeasonPlanSummary[]): PlacedPlan[] {
  return plans.flatMap((p) =>
    p.startsAt
      ? [
          {
            planId: p.id,
            title: p.title,
            startsAt: p.startsAt,
            minutes: p.minutes,
            load: p.load ?? 0,
          },
        ]
      : [],
  );
}

export interface WeekLoad {
  week: SeasonWeek;
  plans: readonly PlacedPlan[];
  sessions: number;
  minutes: number;
  load: number;
  /** load / peak load of the season, 0..1 (for the bar). */
  share: number;
}

const DAY = 86_400_000;

const parseDay = (d: string): number => {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return Date.UTC(y!, (m ?? 1) - 1, day ?? 1);
};
const fmtDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Monday on or before the day (UTC). */
export const mondayOf = (ms: number): number => {
  const dow = (new Date(ms).getUTCDay() + 6) % 7;
  return ms - dow * DAY;
};

export function phaseForWeek(index: number, total: number): SeasonPhase {
  if (total < 3) return "competition";
  const pre = Math.max(1, Math.round(total * 0.15));
  const post = Math.max(1, Math.round(total * 0.1));
  if (index < pre) return "pre_season";
  if (index >= total - post) return "transition";
  return "competition";
}

/** Whole weeks (Monday-first) from the week holding `startsOn` to the one holding `endsOn`. */
export function buildSeasonWeeks(startsOn: string, endsOn: string): SeasonWeek[] {
  const first = mondayOf(parseDay(startsOn));
  const last = mondayOf(parseDay(endsOn));
  if (last < first) return [];
  const total = Math.round((last - first) / (7 * DAY)) + 1;
  return Array.from({ length: total }, (_, index) => ({
    index,
    startsOn: fmtDay(first + index * 7 * DAY),
    phase: phaseForWeek(index, total),
  }));
}

/** Index of the week an ISO time falls in, or -1 when outside the season. */
/**
 * The academy-local day of a moment (a session's startsAt is an instant): Monday 01:00 in Dubai is
 * Sunday in UTC, so slicing the UTC string would put it in the week before (review of R1-89).
 * A plain YYYY-MM-DD stays as it is.
 */
export function localDayOf(iso: string, zone: string | null = getAcademyZone()): string {
  return iso.length > 10 ? academyToday(new Date(iso), zone) : iso;
}

export function weekIndexOf(weeks: readonly SeasonWeek[], iso: string): number {
  if (!weeks.length) return -1;
  const first = parseDay(weeks[0]!.startsOn);
  const idx = Math.floor((mondayOf(parseDay(localDayOf(iso))) - first) / (7 * DAY));
  return idx >= 0 && idx < weeks.length ? idx : -1;
}

export function buildSeasonLoad(
  weeks: readonly SeasonWeek[],
  plans: readonly PlacedPlan[],
): { rows: WeekLoad[]; outside: PlacedPlan[]; peak: number } {
  const buckets: PlacedPlan[][] = weeks.map(() => []);
  const outside: PlacedPlan[] = [];
  for (const p of plans) {
    const i = weekIndexOf(weeks, p.startsAt);
    if (i < 0) outside.push(p);
    else buckets[i]!.push(p);
  }
  const rows = weeks.map((week, i) => {
    const ps = buckets[i]!.slice().sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return {
      week,
      plans: ps,
      sessions: ps.length,
      minutes: ps.reduce((n, p) => n + p.minutes, 0),
      load: ps.reduce((n, p) => n + p.load, 0),
      share: 0,
    };
  });
  const peak = rows.reduce((m, r) => Math.max(m, r.load), 0);
  for (const r of rows) r.share = peak ? r.load / peak : 0;
  return { rows, outside, peak };
}

/** Runs of consecutive weeks in one phase, for the bands. */
export function phaseBands(
  weeks: readonly SeasonWeek[],
): { phase: SeasonPhase; from: number; length: number }[] {
  const out: { phase: SeasonPhase; from: number; length: number }[] = [];
  for (const w of weeks) {
    const last = out[out.length - 1];
    if (last && last.phase === w.phase) last.length += 1;
    else out.push({ phase: w.phase, from: w.index, length: 1 });
  }
  return out;
}
