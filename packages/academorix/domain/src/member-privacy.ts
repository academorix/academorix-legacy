/*
 * Readers of the member privacy settings (spec 057 V.26): `privacy.profile.visibility`
 * (private < team < academy, stricter-only) and `privacy.leaderboards` (opt-out). The values are
 * each member's effective ones (academy floor and lock already applied by the Settings Service);
 * these helpers combine them for one child and decide what another family may see.
 */

export type ProfileVisibility = "private" | "team" | "academy";

const ORDER: readonly ProfileVisibility[] = ["private", "team", "academy"];

const asVisibility = (v: unknown): ProfileVisibility | null =>
  ORDER.includes(v as ProfileVisibility) ? (v as ProfileVisibility) : null;

/**
 * A child's visibility: the strictest of their guardians' (and their own) choices and the
 * academy's value. Unknown values count as `private` (fail closed).
 */
export function effectiveVisibility(
  academy: unknown,
  members: readonly unknown[],
): ProfileVisibility {
  let out = asVisibility(academy) ?? "private";
  for (const m of members) {
    const v = asVisibility(m) ?? "private";
    if (ORDER.indexOf(v) < ORDER.indexOf(out)) out = v;
  }
  return out;
}

/**
 * May a viewer who is not academy staff see this child's name? Their own child (or themself)
 * always; `team` only when the viewer's family is on the same team; `academy` anyone in it.
 */
export function nameVisibleTo(
  visibility: ProfileVisibility,
  viewer: { own: boolean; sameTeam: boolean },
): boolean {
  if (viewer.own) return true;
  if (visibility === "academy") return true;
  if (visibility === "team") return viewer.sameTeam;
  return false;
}

/**
 * The athletes a leaderboard may rank: anyone whose `privacy.leaderboards` (effective, per
 * athlete: false when any guardian opted out) is not false. Every leaderboard must use this.
 */
export function leaderboardEligible<T extends { athleteId: string }>(
  rows: readonly T[],
  optedIn: ReadonlyMap<string, boolean>,
): T[] {
  return rows.filter((r) => optedIn.get(r.athleteId) !== false);
}
