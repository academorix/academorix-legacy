/**
 * Competition analytics & history (plan §44): our record per competition from completed
 * fixtures, seen from our side. Pure and sport-agnostic (only win / draw / loss).
 */

export type FixtureOutcome = "win" | "draw" | "loss";

export interface CompetitionRecord {
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Whole percent of played fixtures won; null before any result. */
  winPct: number | null;
}

/** Fixtures without an outcome (not ours, not played) are ignored. */
export function competitionRecord(
  fixtures: readonly { outcome: FixtureOutcome | null }[],
): CompetitionRecord {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  for (const f of fixtures)
    if (f.outcome === "win") wins++;
    else if (f.outcome === "draw") draws++;
    else if (f.outcome === "loss") losses++;
  const played = wins + draws + losses;
  return {
    played,
    wins,
    draws,
    losses,
    winPct: played === 0 ? null : Math.round((wins / played) * 100),
  };
}

/** One record per competition id, plus the total across all of them. */
export function competitionRecords<C extends string>(
  fixtures: readonly { competitionId: C; outcome: FixtureOutcome | null }[],
): { byCompetition: Map<C, CompetitionRecord>; total: CompetitionRecord } {
  const groups = new Map<C, { outcome: FixtureOutcome | null }[]>();
  for (const f of fixtures)
    groups.set(f.competitionId, [...(groups.get(f.competitionId) ?? []), f]);
  return {
    byCompetition: new Map([...groups].map(([id, fs]) => [id, competitionRecord(fs)])),
    total: competitionRecord(fixtures),
  };
}
