import { APIError } from "encore.dev/api";
import { config, player_development as development, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { NOT_FOUND } from "../../match_analysis/services/access.service";

/*
 * Who may do what for skills challenges (the server's answer; screens only hide). Every read
 * goes through the owning services as the caller:
 *
 * - `video.skillsChallenges` (a tenant capability flag, off everywhere): off → every skills
 *   endpoint answers not_found and nothing is scored.
 * - The team, the coach check (`development.tests.record` on the team) and the caller's own
 *   athletes (children; themself when 18 or over) come from development's `skillsTeam`.
 * - Recording, scoring and a place on the leaderboard need the athlete's own `skills_challenges`
 *   consent (`safety.skillsConsents`; a child also needs `video`), checked when an attempt starts,
 *   before it is scored or accepted, and on every read of the leaderboard and attempts. The
 *   field-camera `video_analysis` consent does not cover a phone clip filmed at home (its text says
 *   no sound and never a rank). A first name on a leaderboard other families see needs the
 *   academy's "show names" setting AND the athlete's `leaderboard_name` consent
 *   (`safety.leaderboardConsents`).
 */

export const SKILLS_FLAG = "video.skillsChallenges";

type Caller = AuthData & { tenantID: string };

/** Off: not_found (the feature does not exist for this academy). */
export async function requireSkillsOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.skillsChallenges" }, { authData: a })).on;
  if (!on) throw APIError.notFound(NOT_FOUND);
}

export type SkillsTeam = Awaited<ReturnType<typeof development.skillsTeam>>;

/** The team and the caller's relation to it; not_found when they have none. */
export async function skillsTeam(a: Caller, teamId: string): Promise<SkillsTeam> {
  try {
    return await development.skillsTeam({ teamId }, { authData: a });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "not_found" || code === "invalid_argument" || code === "permission_denied")
      throw APIError.notFound(NOT_FOUND);
    throw e;
  }
}

/** Of these athletes, the ones with a current skills challenges consent (opt-in). */
export async function recordable(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  return new Set((await safety.skillsConsents({ athleteIds: unique }, { authData: a })).allowed);
}

/** The team's athletes whose attempts may be shown, ranked or counted right now (consent). */
export async function boardAllowed(a: Caller, team: SkillsTeam): Promise<Set<string>> {
  return recordable(
    a,
    team.roster.map((r) => r.athleteId),
  );
}

export const NEEDS_SKILLS_CONSENT =
  "Turn on skills challenges in the Consent Centre to record a challenge";

/** The first-use family consent (27 Nov 2026) is what is missing: the Consent Centre can't help. */
export const NEEDS_FAMILY_CONSENT =
  "Your family's data consent is needed first: agree to it in the app to record a challenge";

/**
 * Why this athlete can't record: the family consent when that is what is missing (a child whose
 * family has not agreed, or whose consent was withdrawn), otherwise the skills challenges toggle.
 */
export async function recordRefusal(a: Caller, athleteId: string): Promise<string> {
  const r = await safety.familyConsents({ athleteIds: [athleteId] }, { authData: a });
  return r.allowed.includes(athleteId) ? NEEDS_SKILLS_CONSENT : NEEDS_FAMILY_CONSENT;
}

/** Of these athletes, the ones whose first name may show to other families (opt-in). */
export async function nameable(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  return new Set(
    (await safety.leaderboardConsents({ athleteIds: unique }, { authData: a })).allowed,
  );
}
