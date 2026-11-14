import { liveMatchEvents, type MatchLogEvent } from "./events";

/*
 * The score is never stored while a match runs: it is computed from the log on every read, so
 * voiding a goal corrects it everywhere at once. Full time copies it into the fixture's result
 * (once, under the fixture's version lock).
 */

export type MatchPhase = "not_started" | "live" | "break" | "full_time";

export interface MatchScore {
  ours: number;
  theirs: number;
}

export interface MatchState extends MatchScore {
  phase: MatchPhase;
  /** The period being played (or last played). 0 before kickoff. */
  period: number;
  /** The latest minute in the log (the clock on the devices runs on from it). */
  minute: number;
}

type Scored = Pick<
  MatchLogEvent,
  "kind" | "side" | "period" | "minute" | "recordedAt" | "voidedAt"
>;

/** Goals for and against, voided goals left out. */
export function scoreFromLog(events: readonly Scored[]): MatchScore {
  let ours = 0;
  let theirs = 0;
  for (const e of liveMatchEvents(events)) {
    if (e.kind !== "goal") continue;
    if (e.side === "ours") ours += 1;
    else if (e.side === "theirs") theirs += 1;
  }
  return { ours, theirs };
}

/** Score, phase, period and minute from the log. */
export function matchState(events: readonly Scored[]): MatchState {
  const live = liveMatchEvents(events);
  let phase: MatchPhase = "not_started";
  let period = 0;
  let minute = 0;
  for (const e of live) {
    minute = Math.max(minute, e.minute);
    period = Math.max(period, e.period);
    if (e.kind === "kickoff") phase = "live";
    else if (e.kind === "period_end" && phase === "live") phase = "break";
    else if (e.kind === "full_time") phase = "full_time";
  }
  return { ...scoreFromLog(live), phase, period, minute };
}

/** Our athletes' goals and assists in the log (voids left out), for the result's scorers. */
export function scorersFromLog(
  events: readonly (Scored & Pick<MatchLogEvent, "athleteId" | "assistAthleteId">)[],
): { goals: Map<string, number>; assists: Map<string, number> } {
  const goals = new Map<string, number>();
  const assists = new Map<string, number>();
  for (const e of liveMatchEvents(events)) {
    if (e.kind !== "goal" || e.side !== "ours") continue;
    if (e.athleteId) goals.set(e.athleteId, (goals.get(e.athleteId) ?? 0) + 1);
    if (e.assistAthleteId)
      assists.set(e.assistAthleteId, (assists.get(e.assistAthleteId) ?? 0) + 1);
  }
  return { goals, assists };
}

/** "W" | "D" | "L" from our side. */
export const matchOutcome = (s: MatchScore): "W" | "D" | "L" =>
  s.ours > s.theirs ? "W" : s.ours < s.theirs ? "L" : "D";
