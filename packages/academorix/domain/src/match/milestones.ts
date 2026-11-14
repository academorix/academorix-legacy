/*
 * Milestones a match can complete: a first goal, a tenth appearance, a hat-trick. Each becomes
 * an award with a celebration, once: first goal and tenth appearance once per athlete ever,
 * a hat-trick once per athlete per fixture (development stores `milestone_awards` unique per
 * athlete / kind / fixture, and passes what was already awarded here).
 */

export const MATCH_MILESTONES = ["first_goal", "ten_appearances", "hat_trick"] as const;
export type MatchMilestone = (typeof MATCH_MILESTONES)[number];

export const MILESTONE_LABEL: Record<MatchMilestone, string> = {
  first_goal: "First goal",
  ten_appearances: "10 appearances",
  hat_trick: "Hat-trick",
};

export interface MilestoneInput {
  athleteId: string;
  fixtureId: string;
  /** Career totals before this fixture was counted. */
  before: { appearances: number; goals: number };
  /** This fixture. */
  fixture: { appeared: boolean; goals: number };
  /** Already awarded: `${kind}` for the once-ever kinds, `${kind}:${fixtureId}` for a hat-trick. */
  awarded: ReadonlySet<string>;
}

export const milestoneKey = (kind: MatchMilestone, fixtureId: string) =>
  kind === "hat_trick" ? `${kind}:${fixtureId}` : kind;

export function milestonesFor(i: MilestoneInput): MatchMilestone[] {
  const out: MatchMilestone[] = [];
  const add = (k: MatchMilestone) => {
    if (!i.awarded.has(milestoneKey(k, i.fixtureId))) out.push(k);
  };
  if (i.before.goals === 0 && i.fixture.goals > 0) add("first_goal");
  if (i.fixture.appeared && i.before.appearances < 10 && i.before.appearances + 1 >= 10)
    add("ten_appearances");
  if (i.fixture.goals >= 3) add("hat_trick");
  return out;
}
