import { liveMatchEvents, type MatchLogEvent } from "./events";
import { fairMinutes } from "./fair-minutes";
import { minutesFromLog } from "./minutes";
import { matchOutcome, scorersFromLog } from "./score";

/*
 * Match Day M2 (plan ai-full-scope §16): the allow-listed facts each AI match text may know.
 * Pure, so the privacy rules are tested without a model:
 *
 *   - never an injury flag, a card of another child, the coach's note text or the opponent's name
 *     (none of them is copied; special-category data never reaches a model);
 *   - children by first name only, and only those with Academorix AI consent (C9); everyone else
 *     is a count ("another player");
 *   - a guardian's / athlete's report is about one child, and only while that child has consent;
 *   - the owner's report carries counts only (results and fair-minutes compliance), no child.
 */

export const MATCH_REPORT_ROLES = ["coach", "guardian", "athlete", "owner"] as const;
export type MatchReportRole = (typeof MATCH_REPORT_ROLES)[number];

type FactEvent = Pick<
  MatchLogEvent,
  | "id"
  | "kind"
  | "minute"
  | "period"
  | "side"
  | "athleteId"
  | "assistAthleteId"
  | "inAthleteId"
  | "outAthleteId"
  | "onPitch"
  | "recordedAt"
  | "voidedAt"
>;

export interface MatchReportInput {
  teamName: string;
  ours: number;
  theirs: number;
  matchLength: number;
  /** The current match minute (half time) — the full length at full time. */
  minute: number;
  events: readonly FactEvent[];
  squad: readonly string[];
  /** First names of squad members. */
  names: ReadonlyMap<string, string>;
  /** Squad members whose Consent Centre allows Academorix AI. */
  consented: ReadonlySet<string>;
}

const OTHER = "another player";

function basics(i: MatchReportInput) {
  const live = liveMatchEvents(i.events);
  const mins = minutesFromLog(live, i.minute);
  const { goals, assists } = scorersFromLog(live);
  const fair = fairMinutes({
    available: i.squad,
    minutes: mins.minutes,
    onPitch: mins.onPitch,
    now: i.minute,
    matchLength: i.matchLength,
  });
  const name = (id: string | null) =>
    id && i.consented.has(id) ? (i.names.get(id) ?? OTHER) : id ? OTHER : null;
  return { live, mins, goals, assists, fair, name };
}

const score = (i: MatchReportInput) => ({
  team: i.teamName,
  ours: i.ours,
  theirs: i.theirs,
  outcome: matchOutcome({ ours: i.ours, theirs: i.theirs }),
});

/** The coach's half-time talk points: the first half so far (no injuries, notes or cards). */
export function halftimeFacts(i: MatchReportInput) {
  const b = basics(i);
  return {
    score: score(i),
    minute: i.minute,
    goals: b.live
      .filter((e) => e.kind === "goal")
      .map((e) => ({
        minute: e.minute,
        side: e.side,
        scorer: e.side === "ours" ? b.name(e.athleteId) : null,
      })),
    substitutionsMade: b.live.filter((e) => e.kind === "substitution").length,
    fairMinutes: {
      target: b.fair.target,
      behind: b.fair.behind.map((r) => ({ player: b.name(r.athleteId), short: r.short })),
    },
  };
}

/** One report's facts; null when the subject child has no AI consent (no report at all). */
export function matchReportFacts(
  role: MatchReportRole,
  i: MatchReportInput,
  subjectAthleteId: string | null = null,
): Record<string, unknown> | null {
  const b = basics(i);
  if (role === "owner")
    return {
      score: score(i),
      fairMinutes: { target: b.fair.target, met: b.fair.met, squad: b.fair.rows.length },
      substitutions: b.live.filter((e) => e.kind === "substitution").length,
    };
  if (role === "coach") {
    const consentedRows = b.fair.rows.filter((r) => i.consented.has(r.athleteId));
    return {
      score: score(i),
      goals: b.live
        .filter((e) => e.kind === "goal")
        .map((e) => ({
          minute: e.minute,
          side: e.side,
          scorer: e.side === "ours" ? b.name(e.athleteId) : null,
          assist: e.side === "ours" ? b.name(e.assistAthleteId) : null,
        })),
      substitutions: b.live.filter((e) => e.kind === "substitution").length,
      minutes: consentedRows.map((r) => ({
        player: i.names.get(r.athleteId) ?? OTHER,
        minutes: r.minutes,
      })),
      otherPlayers: b.fair.rows.length - consentedRows.length,
      fairMinutes: {
        target: b.fair.target,
        met: b.fair.met,
        squad: b.fair.rows.length,
        short: b.fair.rows
          .filter((r) => r.short > 0)
          .map((r) => ({ player: b.name(r.athleteId), short: r.short })),
      },
    };
  }
  // guardian / athlete: one child, only with consent.
  const id = subjectAthleteId;
  if (!id || !i.consented.has(id) || !i.squad.includes(id)) return null;
  const starters = new Set(b.live.find((e) => e.kind === "kickoff")?.onPitch ?? []);
  return {
    score: score(i),
    player: {
      firstName: i.names.get(id) ?? OTHER,
      started: starters.has(id),
      appeared: b.mins.appeared.has(id),
      minutes: b.mins.minutes.get(id) ?? 0,
      goals: b.goals.get(id) ?? 0,
      assists: b.assists.get(id) ?? 0,
    },
    teamGoalMinutes: b.live
      .filter((e) => e.kind === "goal" && e.side === "ours")
      .map((e) => e.minute),
    concededMinutes: b.live
      .filter((e) => e.kind === "goal" && e.side === "theirs")
      .map((e) => e.minute),
  };
}
