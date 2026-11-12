import { APIError } from "encore.dev/api";
import { config, development, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { NOT_FOUND } from "./access";

/*
 * Who may do what for skills challenges (the server's answer; screens only hide). Every read
 * goes through the owning services as the caller:
 *
 * - `video.skillsChallenges` (a tenant capability flag, off everywhere): off → every skills
 *   endpoint answers not_found and nothing is scored.
 * - The team, the coach check (`development.tests.record` on the team) and the caller's own
 *   athletes (children; themself when 18 or over) come from development's `skillsTeam`.
 * - Recording needs the athlete's video analysis consent (`safety.videoConsents`, the same rule as
 *   match video); a first name on a leaderboard other families see needs the academy's
 *   "show names" setting AND the athlete's `leaderboard_name` consent (`safety.leaderboardConsents`).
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

/** Of these athletes, the ones with a current video analysis consent (opt-in). */
export async function recordable(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  return new Set((await safety.videoConsents({ athleteIds: unique }, { authData: a })).allowed);
}

/** Of these athletes, the ones whose first name may show to other families (opt-in). */
export async function nameable(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  return new Set(
    (await safety.leaderboardConsents({ athleteIds: unique }, { authData: a })).allowed,
  );
}
