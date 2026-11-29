/**
 * Competitions, fixtures, results and standings. Our fixtures are mirrored into the
 * schedule as `match` events (the event is the calendar's record; the fixture owns the
 * result); lineups stay in Coach Studio, attached to that event.
 */
import type {
  Competition,
  CompetitionEntry,
  CompetitionFormat,
  Fixture,
  FixtureResult,
  GalaPlacing,
  GalaSwim,
  Id,
  Iso,
  IsoDate,
  LadderChallengeStatus,
  LadderRules,
  LadderStatus,
  LadderWinner,
  Scorer,
  SportKey,
  StandingRow,
} from "@academorix/domain";

import type { TeamRef } from "../client";
import type { RecordedPersonalBest } from "../coaching/development";
import type { Idempotent } from "../core/idempotency";

export interface CompetitionEntryView extends CompetitionEntry {
  ours: boolean;
  team: TeamRef | null;
  /** Withdrawn mid-competition: its unplayed fixtures were cancelled. */
  withdrawn: boolean;
}

export interface FixtureSide {
  entryId: Id<"competitionEntry">;
  name: string;
  ours: boolean;
}

export interface FixtureView extends Omit<Fixture, "scorers" | "swims"> {
  competitionName: string;
  format: CompetitionFormat;
  sportKey: SportKey;
  home: FixtureSide;
  away: FixtureSide | null;
  /** Which side is ours; null when neither (another pairing in our league). */
  ourSide: "home" | "away" | "both" | null;
  team: TeamRef | null;
  /** "2–1", "6–4 7–5", "2–2 (4–3 pens)", null before a result. */
  scoreLabel: string | null;
  /** From our side: win / draw / loss. */
  outcome: "win" | "draw" | "loss" | null;
  canEnterResult: boolean;
}

export interface CompetitionRow extends Competition {
  entries: number;
  ourTeams: readonly TeamRef[];
  fixtures: number;
  played: number;
  nextFixture: FixtureView | null;
  /** Our best table position (league / gala), null for knockouts or before any result. */
  ourPosition: number | null;
  canManage: boolean;
}

export interface StandingRowView extends StandingRow {
  name: string;
  ours: boolean;
  withdrawn: boolean;
}

export interface CompetitionDetail {
  competition: CompetitionRow;
  entries: readonly CompetitionEntryView[];
  rounds: readonly { round: number; label: string; fixtures: readonly FixtureView[] }[];
  /** League / tournament / gala table; null for a cup. */
  standings: readonly StandingRowView[] | null;
  /** How the table is decided, in words ("Win 3 · Draw 1 · Loss 0", tie-breakers). */
  rules: { points: string; tieBreakers: readonly string[]; decider: string | null };
  galaEvents: readonly { key: string; label: string }[];
}

export interface FixtureRosterRow {
  athleteId: Id<"athlete">;
  name: string;
  jersey: number | null;
}

export interface FixtureDetail extends FixtureView {
  scorers: readonly (Scorer & { name: string })[];
  swims: readonly (GalaPlacing & { formatted: string; pb: boolean })[];
  /** Our squad (scorers picker / gala entries). */
  roster: readonly FixtureRosterRow[];
  galaEvents: readonly { key: string; label: string }[];
  scorerLabel: string | null;
  decider: string | null;
  /** The Coach Studio lineup attached to the match event. */
  lineupId: Id<"lineup"> | null;
  /** The caller may cancel or move this fixture (the server's answer). */
  canManage: boolean;
}

export interface CompetitionDraft {
  name: string;
  format: CompetitionFormat;
  sportKey: SportKey;
  ageGroup: string;
  organiser: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  doubleRoundRobin: boolean;
  entries: readonly { name: string; teamId: Id<"team"> | null }[];
  galaEvents?: readonly string[];
  /** Tournament group stage: entries drawn into this many groups (absent or 1 = one table). */
  groups?: number;
  /** First fixture kick-off (local wall time as ISO); later rounds follow every `intervalDays`. */
  firstFixtureAt: Iso;
  intervalDays: number;
  durationMin: number;
  venue: string;
}

export interface FixtureQuery {
  competitionId?: Id<"competition">;
  teamId?: Id<"team">;
  /** `upcoming` = scheduled, soonest first; `results` = completed, latest first. */
  when?: "upcoming" | "results";
  /** Only fixtures involving our teams (default for families / athletes / coaches). */
  oursOnly?: boolean;
}

export interface EnterResultOutcome {
  fixture: FixtureDetail;
  /** Gala times that were personal bests (fed to performance tests + card suggestions). */
  personalBests: readonly RecordedPersonalBest[];
}

// --- ladders (row 2.34) ---------------------------------------------------------------------------

export interface LadderRowView {
  id: Id<"ladder">;
  name: string;
  sportKey: SportKey;
  status: LadderStatus;
  rules: LadderRules;
  createdAt: Iso;
  version: number;
  players: number;
  openChallenges: number;
  /** The top player's name, null on an empty ladder. */
  leader: string | null;
  canManage: boolean;
}

export interface LadderPlayerView {
  id: Id<"ladderPlayer">;
  ladderId: Id<"ladder">;
  athleteId: Id<"athlete">;
  athleteName: string;
  /** 1 = top. */
  position: number;
  joinedAt: Iso;
  /** The caller is this player or their guardian. */
  mine: boolean;
  played: number;
  won: number;
  /** Players this one may challenge right now, when the caller may challenge for them. */
  canChallenge: readonly Id<"ladderPlayer">[];
}

export interface LadderChallengeView {
  id: Id<"ladderChallenge">;
  ladderId: Id<"ladder">;
  challengerId: Id<"ladderPlayer">;
  defenderId: Id<"ladderPlayer">;
  challengerName: string;
  defenderName: string;
  challengerPosition: number;
  defenderPosition: number;
  status: LadderChallengeStatus;
  playBy: Iso;
  /** Challenger is `home`. */
  result: FixtureResult | null;
  winner: LadderWinner | null;
  scoreLabel: string | null;
  createdAt: Iso;
  decidedAt: Iso | null;
  version: number;
  /** Past its play-by time and still open. */
  overdue: boolean;
  canEnterResult: boolean;
  canWithdraw: boolean;
}

export interface LadderDetail {
  ladder: LadderRowView;
  /** Top first. */
  players: readonly LadderPlayerView[];
  /** Open first, then the latest decided. */
  challenges: readonly LadderChallengeView[];
  canEnterResults: boolean;
}

export interface LadderApi {
  /** Staff see every ladder; a player or guardian the ladders they are on. */
  ladders(query?: {
    status?: LadderStatus;
    sportKey?: SportKey;
  }): Promise<readonly LadderRowView[]>;
  ladder(id: Id<"ladder">): Promise<LadderDetail>;
  /** Managers: a ladder with its starting order (top first). Head-to-head sports only. */
  createLadder(
    input: Idempotent & {
      name: string;
      sportKey: SportKey;
      rules?: LadderRules;
      athleteIds: readonly Id<"athlete">[];
    },
  ): Promise<LadderDetail>;
  updateLadder(
    input: Idempotent & { id: Id<"ladder">; version: number; name?: string; rules?: LadderRules },
  ): Promise<LadderDetail>;
  /** Open challenges are withdrawn; the order is kept. Idempotent. */
  archiveLadder(input: Idempotent & { id: Id<"ladder"> }): Promise<LadderDetail>;
  /** Joins at the bottom. */
  addLadderPlayer(
    input: Idempotent & { id: Id<"ladder">; athleteId: Id<"athlete"> },
  ): Promise<LadderDetail>;
  /** Their open challenges are withdrawn; everyone below moves up one. */
  removeLadderPlayer(
    input: Idempotent & { id: Id<"ladder">; playerId: Id<"ladderPlayer"> },
  ): Promise<LadderDetail>;
  /** Re-seed by hand (refused while a challenge is open), with a reason. */
  reorderLadder(
    input: Idempotent & {
      id: Id<"ladder">;
      version: number;
      playerIds: readonly Id<"ladderPlayer">[];
      reason: string;
    },
  ): Promise<LadderDetail>;
  /** Inside the ladder's window rules; a player or guardian only for themselves. */
  challengeLadderPlayer(
    input: Idempotent & {
      id: Id<"ladder">;
      challengerId: Id<"ladderPlayer">;
      defenderId: Id<"ladderPlayer">;
    },
  ): Promise<LadderDetail>;
  /** Validated by the sport's scoring strategy; a challenger's win moves the order. */
  enterLadderResult(
    input: Idempotent & {
      challengeId: Id<"ladderChallenge">;
      version: number;
      result: FixtureResult;
    },
  ): Promise<LadderDetail>;
  /** A walkover: `by` is the side that gave the match away. */
  forfeitLadderChallenge(
    input: Idempotent & {
      challengeId: Id<"ladderChallenge">;
      version: number;
      by: LadderWinner;
    },
  ): Promise<LadderDetail>;
  withdrawLadderChallenge(
    input: Idempotent & { challengeId: Id<"ladderChallenge">; version: number },
  ): Promise<LadderDetail>;
}

export interface CompetitionApi extends LadderApi {
  competitions(query?: {
    status?: Competition["status"];
    sportKey?: SportKey;
  }): Promise<readonly CompetitionRow[]>;
  competition(id: Id<"competition">): Promise<CompetitionDetail>;
  /** Creates the competition, its entries and generated fixtures; ours go on the schedule. */
  createCompetition(input: Idempotent & CompetitionDraft): Promise<CompetitionDetail>;
  fixtures(query?: FixtureQuery): Promise<readonly FixtureView[]>;
  fixture(id: Id<"fixture">): Promise<FixtureDetail>;
  /** Score + scorers, tennis sets, or gala swims. Optimistic lock on `version`. */
  enterFixtureResult(
    input: Idempotent & {
      fixtureId: Id<"fixture">;
      version: number;
      result?: FixtureResult | null;
      scorers?: readonly Scorer[];
      swims?: readonly GalaSwim[];
    },
  ): Promise<EnterResultOutcome>;
  rescheduleFixture(
    input: Idempotent & { fixtureId: Id<"fixture">; startsAt: Iso; venue?: string },
  ): Promise<FixtureDetail>;
  /** Cancels an unplayed league / tournament / gala fixture; its match event goes too. */
  cancelFixture(input: Idempotent & { fixtureId: Id<"fixture"> }): Promise<FixtureDetail>;
  /** Hides the competition; unplayed fixtures are cancelled. A second call is a no-op. */
  archiveCompetition(input: Idempotent & { id: Id<"competition"> }): Promise<CompetitionDetail>;
  /** Adds an entry to a running league / tournament / gala (new rounds are appended). */
  addCompetitionEntry(
    input: Idempotent & { id: Id<"competition">; name: string; teamId: Id<"team"> | null },
  ): Promise<CompetitionDetail>;
  /** Withdraws an entry that hasn't played; its remaining fixtures are cancelled. */
  withdrawCompetitionEntry(
    input: Idempotent & { id: Id<"competition">; entryId: Id<"competitionEntry"> },
  ): Promise<CompetitionDetail>;
}
