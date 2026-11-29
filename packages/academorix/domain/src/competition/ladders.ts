/**
 * Ladders: a standing order of players where anyone may challenge a player a few places
 * above them. A challenger who wins takes the defender's place; the challenge window
 * (how far up, how long to play, how soon a rematch) is the ladder's own rule set.
 *
 * Head-to-head sports only — the match result is validated and decided by the sport's
 * scoring strategy (`scoringStrategy(sport(key).scoring)`), never by a sport's name.
 */
import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";
import type { FixtureResult } from "./results";

export type LadderWinRule = "swap" | "leapfrog";

export const LADDER_WIN_RULE_LABEL: Readonly<Record<LadderWinRule, string>> = {
  swap: "Winner and loser swap places",
  leapfrog: "Winner takes the place, everyone between moves down one",
};

export interface LadderRules {
  /** How many places above themselves a player may challenge (1–10). */
  challengeRange: number;
  /** Days the match must be played in before the defender forfeits (1–30). */
  responseDays: number;
  /** Days before the same two players may meet again (0–60). */
  rematchDays: number;
  /** Open challenges a player may be part of at once (1–3). */
  maxOpen: number;
  /** What a challenger's win does to the order. */
  onWin: LadderWinRule;
}

export const DEFAULT_LADDER_RULES: LadderRules = {
  challengeRange: 2,
  responseDays: 7,
  rematchDays: 14,
  maxOpen: 1,
  onWin: "swap",
};

export type LadderStatus = "active" | "archived";
export type LadderChallengeStatus = "open" | "played" | "forfeited" | "withdrawn";
export type LadderWinner = "challenger" | "defender";

export const LADDER_CHALLENGE_STATUS_LABEL: Readonly<Record<LadderChallengeStatus, string>> = {
  open: "To play",
  played: "Played",
  forfeited: "Forfeited",
  withdrawn: "Withdrawn",
};

export interface Ladder {
  id: Id<"ladder">;
  name: string;
  sportKey: SportKey;
  status: LadderStatus;
  rules: LadderRules;
  createdAt: Iso;
  version: number;
}

export interface LadderPlayer {
  id: Id<"ladderPlayer">;
  ladderId: Id<"ladder">;
  athleteId: Id<"athlete">;
  /** 1 = top of the ladder. */
  position: number;
  joinedAt: Iso;
}

export interface LadderChallenge {
  id: Id<"ladderChallenge">;
  ladderId: Id<"ladder">;
  challengerId: Id<"ladderPlayer">;
  defenderId: Id<"ladderPlayer">;
  /** Places when the challenge was made. */
  challengerPosition: number;
  defenderPosition: number;
  status: LadderChallengeStatus;
  /** The match must be played by then. */
  playBy: Iso;
  /** Challenger is `home`, defender is `away`. */
  result: FixtureResult | null;
  winner: LadderWinner | null;
  createdAt: Iso;
  decidedAt: Iso | null;
  version: number;
}

const DAY = 86_400_000;
const int = (n: unknown, lo: number, hi: number) =>
  typeof n === "number" && Number.isInteger(n) && n >= lo && n <= hi;

/** Why these rules can't be saved, or null. */
export function validateLadderRules(r: LadderRules): string | null {
  if (!int(r.challengeRange, 1, 10)) return "Players can challenge 1 to 10 places above them";
  if (!int(r.responseDays, 1, 30)) return "Give 1 to 30 days to play a challenge";
  if (!int(r.rematchDays, 0, 60)) return "A rematch wait is 0 to 60 days";
  if (!int(r.maxOpen, 1, 3)) return "A player can have 1 to 3 open challenges";
  if (r.onWin !== "swap" && r.onWin !== "leapfrog") return "Choose what a win does to the order";
  return null;
}

/** When a challenge made at `now` must be played by. */
export function ladderPlayBy(rules: LadderRules, now: number): number {
  return now + rules.responseDays * DAY;
}

export interface ChallengeCheck {
  rules: LadderRules;
  challenger: { id: string; position: number };
  defender: { id: string; position: number };
  /** Every open challenge on the ladder. */
  open: readonly { challengerId: string; defenderId: string }[];
  /** Decided challenges (played or forfeited) with their decision time, ms. */
  decided: readonly { challengerId: string; defenderId: string; decidedAt: number }[];
  now: number;
}

/** Why this challenge isn't allowed by the ladder's window rules, or null. */
export function challengeBlocker(c: ChallengeCheck): string | null {
  if (c.challenger.id === c.defender.id) return "A player can't challenge themselves";
  if (c.defender.position >= c.challenger.position)
    return "Challenge a player above you on the ladder";
  const gap = c.challenger.position - c.defender.position;
  if (gap > c.rules.challengeRange)
    return `Challenges reach ${c.rules.challengeRange} place${c.rules.challengeRange === 1 ? "" : "s"} up — this player is ${gap} above`;
  const pair = (x: { challengerId: string; defenderId: string }) =>
    (x.challengerId === c.challenger.id && x.defenderId === c.defender.id) ||
    (x.challengerId === c.defender.id && x.defenderId === c.challenger.id);
  if (c.open.some(pair)) return "These two already have a challenge to play";
  const openOf = (id: string) =>
    c.open.filter((x) => x.challengerId === id || x.defenderId === id).length;
  if (openOf(c.challenger.id) >= c.rules.maxOpen)
    return "The challenger already has an open challenge to play first";
  if (openOf(c.defender.id) >= c.rules.maxOpen)
    return "That player already has an open challenge to play first";
  const last = c.decided
    .filter(pair)
    .reduce<number | null>((m, x) => (m === null || x.decidedAt > m ? x.decidedAt : m), null);
  if (last !== null && c.rules.rematchDays > 0) {
    const free = last + c.rules.rematchDays * DAY;
    if (c.now < free) {
      const days = Math.ceil((free - c.now) / DAY);
      return `These two played recently — a rematch opens in ${days} day${days === 1 ? "" : "s"}`;
    }
  }
  return null;
}

/** The player ids a challenger at `position` may challenge, given the order (top first). */
export function challengeTargets(
  order: readonly string[],
  challengerId: string,
  rules: LadderRules,
): string[] {
  const i = order.indexOf(challengerId);
  if (i <= 0) return [];
  return order.slice(Math.max(0, i - rules.challengeRange), i);
}

/**
 * The order (top first) after a decided challenge. A defender's win changes nothing; a
 * challenger's win swaps the two, or lifts the challenger into the defender's place and
 * moves everyone between down one.
 */
export function applyLadderResult(
  order: readonly string[],
  challengerId: string,
  defenderId: string,
  winner: LadderWinner,
  onWin: LadderWinRule,
): string[] {
  const out = [...order];
  const ci = out.indexOf(challengerId);
  const di = out.indexOf(defenderId);
  if (winner === "defender" || ci < 0 || di < 0 || ci <= di) return out;
  if (onWin === "swap") {
    out[ci] = defenderId;
    out[di] = challengerId;
    return out;
  }
  out.splice(ci, 1);
  out.splice(di, 0, challengerId);
  return out;
}

/** An open challenge whose play-by time has passed: the defender forfeits. */
export function challengeOverdue(
  c: Pick<LadderChallenge, "status"> & { playBy: number },
  now: number,
): boolean {
  return c.status === "open" && now > c.playBy;
}

/** "6–4 7–5" for sets, "21–15" for a score (challenger first). */
export function ladderScoreLabel(r: FixtureResult | null): string | null {
  if (!r) return null;
  if (r.kind === "sets") return r.sets.map((s) => `${s.home}–${s.away}`).join(" ");
  const base = `${r.home}–${r.away}`;
  return r.decider ? `${base} (${r.decider.home}–${r.decider.away})` : base;
}
