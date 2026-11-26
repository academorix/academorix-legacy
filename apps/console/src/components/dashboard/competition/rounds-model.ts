/** Rounds of a competition: order, progress and status, from the rounds the competition read already carries. Pure. */
import type { FixtureView } from "@academorix/api";

export type RoundState = "upcoming" | "inProgress" | "done" | "called_off";

export interface RoundSummary {
  round: number;
  label: string;
  total: number;
  completed: number;
  /** Postponed or cancelled. */
  held: number;
  state: RoundState;
  /** Earliest start in the round (ISO), null when it has no fixture. */
  startsAt: string | null;
}

/** One summary per round, in round order. A round with every fixture cancelled is called off. */
export function summariseRounds(
  rounds: readonly { round: number; label: string; fixtures: readonly FixtureView[] }[],
): RoundSummary[] {
  return [...rounds]
    .sort((a, b) => a.round - b.round)
    .map((r) => {
      const completed = r.fixtures.filter((f) => f.status === "completed").length;
      const cancelled = r.fixtures.filter((f) => f.status === "cancelled").length;
      const held = r.fixtures.filter(
        (f) => f.status === "postponed" || f.status === "cancelled",
      ).length;
      const playable = r.fixtures.length - cancelled;
      const state: RoundState =
        r.fixtures.length > 0 && playable === 0
          ? "called_off"
          : playable > 0 && completed >= playable
            ? "done"
            : completed > 0
              ? "inProgress"
              : "upcoming";
      const starts = r.fixtures.map((f) => f.startsAt).sort();
      return {
        round: r.round,
        label: r.label,
        total: r.fixtures.length,
        completed,
        held,
        state,
        startsAt: starts[0] ?? null,
      };
    });
}

/** The round to look at first: the first one still open, else the last. */
export function currentRound(rounds: readonly RoundSummary[]): number | null {
  const open = rounds.find((r) => r.state === "inProgress" || r.state === "upcoming");
  return open?.round ?? rounds[rounds.length - 1]?.round ?? null;
}
