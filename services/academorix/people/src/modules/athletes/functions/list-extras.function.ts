import type { AdminAthleteRowWire } from "../../people/functions/wire.function";

/*
 * The two extras the athletes list adds to a page of rows (ACA-2678), as pure joins over what
 * scheduling and commerce answered: no I/O, no Encore, no clock. `list-extras.service.ts` does the
 * calls; these only pick and shape. Money stays integer minor units (the late total is commerce's,
 * summed there); wording is the console's, from the sport's terminology, never decided here.
 */

/** One team's next scheduled session, as scheduling answers it (`nextSessions`). */
export interface TeamNextSession {
  teamId: string;
  eventId: string;
  title: string;
  kind: string;
  startsAt: string;
}

/** How late one athlete's family is, as commerce answers it (`athleteBalances` → `late`). */
export interface AthleteLate {
  daysLate: number;
  oldestDueOn: string;
  overdueMinor: number;
  currency: string;
}

/**
 * The athlete's next session: the earliest start across the sessions of their active teams, the
 * team's name beside it. Equal starts keep the first team in the row's own team order, so the
 * answer never depends on a map's iteration order. Null when none of their teams has one.
 */
export function nextSessionOf(
  teams: readonly { id: string; name: string }[],
  byTeam: ReadonlyMap<string, TeamNextSession>,
): AdminAthleteRowWire["nextSession"] {
  let best: { s: TeamNextSession; teamName: string } | null = null;
  for (const t of teams) {
    const s = byTeam.get(t.id);
    if (!s) continue;
    if (best === null || Date.parse(s.startsAt) < Date.parse(best.s.startsAt))
      best = { s, teamName: t.name };
  }
  return best
    ? {
        eventId: best.s.eventId,
        title: best.s.title,
        kind: best.s.kind,
        startsAt: best.s.startsAt,
        teamName: best.teamName,
      }
    : null;
}

/** The fee chip's wire from commerce's answer; null when nothing is late. */
export function feeLateOf(late: AthleteLate | null | undefined): AdminAthleteRowWire["feeLate"] {
  if (!late || late.daysLate < 1 || late.overdueMinor <= 0) return null;
  return {
    daysLate: late.daysLate,
    oldestDueOn: late.oldestDueOn,
    amount: { amountMinor: late.overdueMinor, currency: late.currency },
  };
}
