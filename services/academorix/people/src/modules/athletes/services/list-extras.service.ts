import { warn } from "encore.dev/log";
import { commerce, scheduling } from "~encore/clients";

import { can } from "#lib/authz";
import {
  feeLateOf,
  nextSessionOf,
  type AthleteLate,
  type TeamNextSession,
} from "../functions/list-extras.function";
import type { AdminAthleteRowWire } from "../../people/functions/wire.function";
import type { Caller } from "./access.service";

/*
 * The athletes list's "Next session" column and "N days late" chip (ACA-2678). Added to ONE page of
 * rows, after the page was cut: the caller's reach, filters and paging are already decided, so these
 * reads only answer for athletes the caller may see (never a list-wide fan-out). Both are best
 * effort, like the Families page's balances: if scheduling or commerce can't answer, the rows keep
 * `null` and the list still loads.
 *
 *  - next session: scheduling's `nextSessions` for the page's teams (the athlete's active teams);
 *  - fee chip: commerce's `athleteBalances` `late`, only for an athlete whose scope the caller holds
 *    `households.view` at (the same permission that shows the Families page its balances), so a coach
 *    or a medical / finance-only reader never learns a family's arrears from the list.
 */

/** One call's size: scheduling answers for at most 200 teams, commerce for at most 500 athletes. */
const TEAM_BATCH = 200;
const ATHLETE_BATCH = 500;

/** Returns the page's rows with `nextSession` and `feeLate` filled in (a copy; the input is untouched). */
export async function withListExtras(
  a: Caller,
  items: readonly AdminAthleteRowWire[],
  scopePathOf: (athleteId: string) => string | undefined,
): Promise<AdminAthleteRowWire[]> {
  if (!items.length) return [];
  const [sessions, late] = await Promise.all([
    nextSessionsOf([...new Set(items.flatMap((r) => r.teams.map((t) => t.id)))]),
    lateOf(
      items
        .map((r) => r.athlete.id as string)
        .filter((id) => {
          const path = scopePathOf(id);
          return path !== undefined && can(a, "households.view", path);
        }),
    ),
  ]);
  return items.map((r) => ({
    ...r,
    nextSession: nextSessionOf(r.teams, sessions),
    feeLate: feeLateOf(late.get(r.athlete.id as string)),
  }));
}

async function nextSessionsOf(teamIds: readonly string[]): Promise<Map<string, TeamNextSession>> {
  const out = new Map<string, TeamNextSession>();
  for (let i = 0; i < teamIds.length; i += TEAM_BATCH) {
    try {
      const r = await scheduling.nextSessions({ teamIds: teamIds.slice(i, i + TEAM_BATCH) });
      for (const s of r.sessions) out.set(s.teamId, s);
    } catch (e) {
      warn("athletes list: next sessions unavailable", { error: String(e) });
      return new Map();
    }
  }
  return out;
}

async function lateOf(athleteIds: readonly string[]): Promise<Map<string, AthleteLate>> {
  const out = new Map<string, AthleteLate>();
  for (let i = 0; i < athleteIds.length; i += ATHLETE_BATCH) {
    try {
      const r = await commerce.athleteBalances({
        athleteIds: athleteIds.slice(i, i + ATHLETE_BATCH),
      });
      for (const b of r.balances)
        if (b.late)
          out.set(b.athleteId, {
            daysLate: b.late.daysLate,
            oldestDueOn: b.late.oldestDueOn,
            overdueMinor: b.late.overdueMinor,
            currency: b.currency,
          });
    } catch (e) {
      warn("athletes list: commerce balances unavailable", { error: String(e) });
      return new Map();
    }
  }
  return out;
}
