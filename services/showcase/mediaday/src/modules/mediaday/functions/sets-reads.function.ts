import type { MediadayAiPortraitAnswer, MediadayPhotoAnswer } from "@academorix/domain";
import { people, safety, scheduling } from "~encore/clients";

import type { CallOpts } from "./portrait-files.function";

/*
 * Every read Media day sets make of another service, in one place (ACA-867 slice 2). Tenant from
 * the caller's AuthData (or the system's, for the sweep); ids in, the few facts a set needs out.
 *
 *   teamFacts(ids)        scheduling: name, sport, node of active teams
 *   allTeams()            scheduling: every active team (to filter sets by reach)
 *   careOf(...)           safety: athletes (name, age, status, node, teams, guardians, own login)
 *                         and people's names (500 athletes per call)
 *   photoAnswers(ids)     safety: the Consent Centre's photo answer in force now (yes / none)
 *   aiPortraitAnswers     the AI portrait answer (see its note: fails closed until ACA-1969)
 *   membershipEnded(ids)  people: archived or gone, for the reference photo sweep
 */

export interface TeamFacts {
  id: string;
  name: string;
  sportKey: string;
  scopePath: string;
}

const chunks = <T>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};

const toTeam = (t: { id: string; name: string; sportKey: string; scopePath: string }) => ({
  id: t.id,
  name: t.name,
  sportKey: t.sportKey,
  scopePath: t.scopePath,
});

/** Active teams by id (a closed or unknown team is absent). */
export async function teamFacts(
  teamIds: readonly string[],
  opts?: CallOpts,
): Promise<Map<string, TeamFacts>> {
  const ids = [...new Set(teamIds)];
  if (!ids.length) return new Map();
  const { teams } = await scheduling.teamsInfo({ teamIds: ids }, opts);
  return new Map(teams.map((t) => [t.id, toTeam(t)]));
}

/** Every active team of the academy. */
export async function allTeams(opts?: CallOpts): Promise<TeamFacts[]> {
  const { teams } = await scheduling.teamsInfo({}, opts);
  return teams.map(toTeam);
}

export interface AthleteFacts {
  id: string;
  name: string;
  age: number | null;
  status: string;
  scopePath: string;
  athleteUserId: string | null;
  guardianUserIds: string[];
  teams: { teamId: string; teamPath: string }[];
}

export interface CareFacts {
  athletes: Map<string, AthleteFacts>;
  /** People's display names by user id (staff and family). */
  names: Map<string, string>;
}

/** Athletes (by id, or every athlete of some teams) and the names of some users. */
export async function careOf(
  req: { athleteIds?: readonly string[]; teamIds?: readonly string[]; userIds?: readonly string[] },
  opts?: CallOpts,
): Promise<CareFacts> {
  const athletes = new Map<string, AthleteFacts>();
  const names = new Map<string, string>();
  const athleteIds = [...new Set(req.athleteIds ?? [])];
  const userIds = [...new Set(req.userIds ?? [])].filter(Boolean);
  const calls: {
    athleteIds?: string[];
    teamIds?: string[];
    userIds?: string[];
  }[] = chunks(athleteIds, 500).map((ids) => ({ athleteIds: ids }));
  if (req.teamIds?.length) calls.push({ teamIds: [...req.teamIds] });
  if (userIds.length) calls.push({ userIds });
  for (const call of calls) {
    const out = await safety.careContext(call, opts);
    for (const x of out.athletes)
      athletes.set(x.id, {
        id: x.id,
        name: `${x.firstName} ${x.lastName}`.trim(),
        age: Number.isFinite(x.age) ? x.age : null,
        status: x.status,
        scopePath: x.scopePath,
        athleteUserId: x.athleteUserId ?? null,
        guardianUserIds: [...x.guardianUserIds],
        teams: x.teams.map((t) => ({ teamId: t.teamId, teamPath: t.teamPath })),
      });
    for (const p of out.people) names.set(p.userId, p.name);
  }
  return { athletes, names };
}

/**
 * The photo answer in force now (safety applies the current wording and the academy's grace):
 * `yes` (allowed), `no` (the latest decision is a "no": the member reads Declined,
 * `photo_consent_refused`, never waiting) or `none` (never asked, or a yes that lapsed). Only `yes`
 * lets a job start. Safety's existing read answers both lists (ACA-867, CTO 2 Dec 2026).
 */
export async function photoAnswers(
  athleteIds: readonly string[],
  opts?: CallOpts,
): Promise<Map<string, MediadayPhotoAnswer>> {
  const ids = [...new Set(athleteIds)];
  const allowed = new Set<string>();
  const declined = new Set<string>();
  for (const part of chunks(ids, 500)) {
    const r = await safety.photoConsents({ athleteIds: part }, opts);
    for (const id of r.allowed) allowed.add(id);
    for (const id of r.declined) declined.add(id);
  }
  return new Map(
    ids.map((id): [string, MediadayPhotoAnswer] => [
      id,
      allowed.has(id) ? "yes" : declined.has(id) ? "no" : "none",
    ]),
  );
}

/**
 * The AI portrait answer per athlete. FAILS CLOSED: the AI portrait consent kind and its read
 * (`safety.aiPortraitConsents`, ACA-1969, mediaday migration 5) are not on this branch's base, so
 * no athlete reads `yes` here: an asked family is `asked`, any other `not_asked`. Nobody is ready
 * and no set job can start until ACA-1969 lands and this read becomes its answer (allowed → `yes`).
 * The worker asks again before the provider runs (ACA-1969's `portraitConsentVerdict`).
 */
export async function aiPortraitAnswers(
  athleteIds: readonly string[],
  asked: ReadonlySet<string>,
): Promise<Map<string, MediadayAiPortraitAnswer>> {
  return new Map(
    [...new Set(athleteIds)].map((id): [string, MediadayAiPortraitAnswer] => [
      id,
      asked.has(id) ? "asked" : "not_asked",
    ]),
  );
}

/**
 * Whose membership with the academy ended: people answers `archived`, or no longer knows the
 * athlete. Null when people could not be read: the sweep then applies the time rule only and
 * deletes nothing on a guess.
 */
export async function membershipEnded(
  athleteIds: readonly string[],
  opts?: CallOpts,
): Promise<Set<string> | null> {
  const ids = [...new Set(athleteIds)];
  const known = new Map<string, string>();
  try {
    for (const part of chunks(ids, 200))
      for (const x of (await people.athleteSummaries({ ids: part }, opts)).athletes)
        known.set(x.id, x.status);
  } catch {
    return null;
  }
  return new Set(ids.filter((id) => (known.get(id) ?? "archived") === "archived"));
}
