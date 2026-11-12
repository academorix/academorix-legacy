/**
 * Goals achieved and missed per period (ANALYTICS.md `dev.goals_achieved`, `dev.goals_missed`):
 * the last 30 days and the 30 before, from the dates a goal was settled. Counts only, never a
 * goal's title or athlete. A goal settled before dates were kept carries null and is left out.
 */
export interface GoalSettledFact {
  status: string;
  /** ISO timestamps; null when not settled that way (or settled before the date was kept). */
  achievedAt: string | null;
  missedAt: string | null;
}

export interface GoalsSettled {
  achieved: { value: number; previous: number };
  missed: { value: number; previous: number };
}

const DAY = 86_400_000;

export function goalsSettled(goals: readonly GoalSettledFact[], now: Date): GoalsSettled {
  const t = now.getTime();
  const cut = (days: number) => new Date(t - days * DAY).toISOString();
  const [c30, c60] = [cut(30), cut(60)];
  // The end is exclusive; a millisecond on lets a goal settled "now" count.
  const to = new Date(t + 1).toISOString();
  const count = (pick: (g: GoalSettledFact) => string | null, from: string, until: string) =>
    goals.filter((g) => {
      const at = pick(g);
      return at !== null && at >= from && at < until;
    }).length;
  const achieved = (g: GoalSettledFact) => (g.status === "achieved" ? g.achievedAt : null);
  const missed = (g: GoalSettledFact) => (g.status === "missed" ? g.missedAt : null);
  return {
    achieved: { value: count(achieved, c30, to), previous: count(achieved, c60, c30) },
    missed: { value: count(missed, c30, to), previous: count(missed, c60, c30) },
  };
}
