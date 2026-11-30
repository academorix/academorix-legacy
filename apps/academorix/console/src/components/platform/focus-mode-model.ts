import type { FixtureView, RegisterRow, RosterTeam } from "@academorix/api";

/*
 * Focus Mode figures (spec 056 §17): the numbers a coach or the front desk watches on a big
 * screen during a session, a roster check or a fixture day. Pure, so the TV view and its test
 * agree; the screens feed them the same rows their tables hold, which the live feed refreshes.
 */

/** One progress bar: `value` of `max`, with a stable id. */
export interface FocusProgress {
  id: string;
  label: string;
  value: number;
  max: number;
}

export interface RegisterFocus {
  present: number;
  absent: number;
  /** On a roster, not yet marked either way. */
  unmarked: number;
  expected: number;
  progress: FocusProgress[];
}

/** Today's registers: present / absent across them, one bar per session (marked of roster). */
export function registerFocus(
  rows: readonly RegisterRow[],
  day: string,
  /** The day an instant falls on; the academy's calendar day when given, else the UTC date. */
  dayOf: (iso: string) => string = (iso) => iso.slice(0, 10),
): RegisterFocus {
  const today = rows.filter((r) => dayOf(r.session.event.startsAt) === day);
  let present = 0;
  let marked = 0;
  let expected = 0;
  for (const r of today) {
    present += r.present;
    marked += r.marked;
    expected += r.rosterSize;
  }
  return {
    present,
    absent: marked - present,
    unmarked: Math.max(0, expected - marked),
    expected,
    progress: [...today]
      .sort((a, b) => a.session.event.startsAt.localeCompare(b.session.event.startsAt))
      .map((r) => ({
        id: r.session.event.id,
        label: `${r.session.team.name} · ${r.session.event.title}`,
        value: r.marked,
        max: r.rosterSize,
      })),
  };
}

export interface RosterFocus {
  players: number;
  cleared: number;
  expired: number;
  unknown: number;
  progress: FocusProgress[];
}

/** Rosters: eligibility counts, one bar per team (players of capacity). */
export function rosterFocus(teams: readonly RosterTeam[]): RosterFocus {
  const out: RosterFocus = { players: 0, cleared: 0, expired: 0, unknown: 0, progress: [] };
  for (const t of teams) {
    for (const p of t.players) {
      out.players += 1;
      if (p.eligibility === "cleared") out.cleared += 1;
      else if (p.eligibility === "clearance_expired") out.expired += 1;
      else out.unknown += 1;
    }
    out.progress.push({
      id: t.teamId,
      label: t.name,
      value: t.players.length,
      max: t.capacity,
    });
  }
  return out;
}

export interface FixtureDayFocus {
  fixtures: number;
  completed: number;
  /** Started (or past) with no result yet, and we may enter it. */
  resultDue: number;
  wins: number;
  draws: number;
  losses: number;
  /** One bar per competition: completed of its fixtures that day. */
  progress: FocusProgress[];
}

/** One day's fixtures: how many are played, which results are due, how ours went. */
export function fixtureDayFocus(
  fixtures: readonly FixtureView[],
  day: string,
  now: number,
): FixtureDayFocus {
  const out: FixtureDayFocus = {
    fixtures: 0,
    completed: 0,
    resultDue: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    progress: [],
  };
  const bars = new Map<string, FocusProgress>();
  for (const f of fixtures) {
    if (f.startsAt.slice(0, 10) !== day) continue;
    out.fixtures += 1;
    let bar = bars.get(f.competitionId);
    if (!bar) {
      bar = { id: f.competitionId, label: f.competitionName, value: 0, max: 0 };
      bars.set(f.competitionId, bar);
    }
    bar.max += 1;
    if (f.status === "completed") bar.value += 1;
    if (f.status === "completed") out.completed += 1;
    else if (f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < now)
      out.resultDue += 1;
    if (f.outcome === "win") out.wins += 1;
    else if (f.outcome === "draw") out.draws += 1;
    else if (f.outcome === "loss") out.losses += 1;
  }
  out.progress = [...bars.values()];
  return out;
}

/** 0–100 for a progress bar; an empty max is 0, never NaN. */
export const percent = (p: Pick<FocusProgress, "value" | "max">) =>
  p.max > 0 ? Math.min(100, Math.round((p.value / p.max) * 100)) : 0;
