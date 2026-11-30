/*
 * Fair minutes (rules first, no AI): every available player should reach a share of the match.
 * The panel shows who is behind, suggests a swap (the bench player furthest behind for the
 * player on the pitch furthest ahead) and reminds the coach every few minutes while someone is
 * behind. Never a ranking of children: it is about time on the pitch only.
 */

export interface FairMinutesRule {
  /** The share of the match each available player should play (0 … 1). */
  minShare: number;
  /** Remind the coach at most every N match minutes while someone is behind. */
  reminderEvery: number;
}

export const DEFAULT_FAIR_MINUTES_RULE: Readonly<FairMinutesRule> = {
  minShare: 0.5,
  reminderEvery: 10,
};

export interface FairMinutesInput {
  /** The players available for this match (the squad minus absentees). */
  available: readonly string[];
  minutes: ReadonlyMap<string, number>;
  onPitch: ReadonlySet<string>;
  /** The current match minute. */
  now: number;
  /** The full match length in minutes (periods × period length). */
  matchLength: number;
  rule?: FairMinutesRule;
}

export interface FairMinutesRow {
  athleteId: string;
  minutes: number;
  target: number;
  /** Minutes still needed to reach the target. */
  short: number;
  /** Can't reach the target any more even if they play every remaining minute. */
  atRisk: boolean;
  onPitch: boolean;
}

export interface FairMinutesReport {
  target: number;
  rows: FairMinutesRow[];
  /** Behind and not on the pitch, most short first. */
  behind: FairMinutesRow[];
  suggestion: { inAthleteId: string; outAthleteId: string } | null;
  /** How many available players reached the target (for the owner's compliance card at full time). */
  met: number;
}

export function fairMinutes(i: FairMinutesInput): FairMinutesReport {
  const rule = i.rule ?? DEFAULT_FAIR_MINUTES_RULE;
  const target = Math.round(i.matchLength * Math.min(1, Math.max(0, rule.minShare)));
  const left = Math.max(0, i.matchLength - i.now);
  const rows = [...new Set(i.available)].map((athleteId): FairMinutesRow => {
    const m = i.minutes.get(athleteId) ?? 0;
    const short = Math.max(0, target - m);
    return {
      athleteId,
      minutes: m,
      target,
      short,
      atRisk: short > left,
      onPitch: i.onPitch.has(athleteId),
    };
  });
  const behind = rows
    .filter((r) => r.short > 0 && !r.onPitch)
    .sort((a, b) => b.short - a.short || a.athleteId.localeCompare(b.athleteId));
  const ahead = rows
    .filter((r) => r.onPitch)
    .sort(
      (a, b) =>
        b.minutes - b.target - (a.minutes - a.target) || a.athleteId.localeCompare(b.athleteId),
    );
  const first = behind[0];
  const out = ahead[0];
  const suggestion =
    first && out && out.minutes >= out.target
      ? { inAthleteId: first.athleteId, outAthleteId: out.athleteId }
      : null;
  return { target, rows, behind, suggestion, met: rows.filter((r) => r.short === 0).length };
}

/** Whether the panel should remind the coach now (someone behind, and not reminded lately). */
export function fairMinutesReminderDue(
  report: Pick<FairMinutesReport, "behind">,
  now: number,
  lastReminderAt: number | null,
  rule: FairMinutesRule = DEFAULT_FAIR_MINUTES_RULE,
): boolean {
  if (!report.behind.length) return false;
  return lastReminderAt === null || now - lastReminderAt >= rule.reminderEvery;
}
