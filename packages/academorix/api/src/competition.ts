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
  Scorer,
  SportKey,
  StandingRow,
} from "@academorix/domain";

import type { TeamRef } from "./client";
import type { RecordedPersonalBest } from "./development";

interface Idempotent {
  idempotencyKey: string;
}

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
  /** `hidden`: the child's privacy setting hides their name from this viewer (spec 057 V.26). */
  scorers: readonly (Scorer & { name: string; hidden?: boolean })[];
  swims: readonly (GalaPlacing & { formatted: string; pb: boolean; hidden?: boolean })[];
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

export interface CompetitionApi {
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
