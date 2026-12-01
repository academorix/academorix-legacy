import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { FixtureResult, GalaSwim, LadderRules, Scorer } from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * competition's tables. Read models (teams, athletes, squads, guardian links) are fed by
 * their owners' events and internal sync endpoints; competitions, entries and fixtures are
 * this service's own records. Standings are computed on read from the fixtures, never stored.
 */

const ts = () => p.datetime().columnType("timestamptz");
const textArray = () => p.array().columnType("text[]").defaultRaw("'{}'");

export const CompTeamRow = defineEntity({
  name: "CompTeamRow",
  tableName: "comp_teams",
  filters: scopedFilters(),
  properties: {
    id: publicIdPk("team"),
    ...scopedColumns(),
    name: p.text(),
    sportKey: p.text(),
    ageGroup: p.text(),
    level: p.text(),
    seasonId: p.text().nullable(),
    status: p.text(),
    updatedAt: ts(),
  },
});

export const CompAthleteRow = defineEntity({
  name: "CompAthleteRow",
  tableName: "comp_athletes",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("athlete"),
    ...tenantColumns(),
    firstName: p.text(),
    lastName: p.text(),
    selfUserId: publicIdRef("user").nullable(),
    updatedAt: ts(),
  },
});

/** Read model: a placement (squads for scorers and gala entries). */
export const CompSquadRow = defineEntity({
  name: "CompSquadRow",
  tableName: "comp_squads",
  filters: tenantFilters(),
  properties: {
    enrollmentId: publicIdPk("enrollment").fieldName("enrollment_id"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    teamId: publicIdRef("team"),
    jersey: p.integer().nullable(),
    active: p.boolean(),
    updatedAt: ts(),
  },
});

export const CompGuardianRow = defineEntity({
  name: "CompGuardianRow",
  tableName: "comp_guardians",
  filters: tenantFilters(),
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    updatedAt: ts(),
  },
});

export const CompetitionRow = defineEntity({
  name: "CompetitionRow",
  tableName: "competitions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("competition"),
    ...tenantColumns(),
    name: p.text(),
    format: p.text(),
    sportKey: p.text(),
    seasonId: p.text(),
    ageGroup: p.text(),
    organiser: p.text(),
    status: p.text(),
    startsOn: p.text(),
    endsOn: p.text().nullable(),
    doubleRoundRobin: p.boolean(),
    galaEvents: textArray(),
    intervalDays: p.integer(),
    durationMin: p.integer(),
    venue: p.text(),
    createdBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

export const EntryRow = defineEntity({
  name: "EntryRow",
  tableName: "competition_entries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("competitionEntry"),
    ...tenantColumns(),
    competitionId: publicIdRef("competition"),
    name: p.text(),
    teamId: publicIdRef("team").nullable(),
    seed: p.integer().nullable(),
    groupName: p.text().nullable(),
    /** Withdrawn mid-competition: kept in the table (marked), remaining fixtures cancelled. */
    withdrawnAt: ts().nullable(),
  },
});

export const FixtureRow = defineEntity({
  name: "FixtureRow",
  tableName: "fixtures",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("fixture"),
    ...tenantColumns(),
    competitionId: publicIdRef("competition"),
    round: p.integer(),
    roundLabel: p.text(),
    homeEntryId: publicIdRef("competitionEntry"),
    awayEntryId: publicIdRef("competitionEntry").nullable(),
    /** Our team in the fixture (home first), null when neither side is ours. */
    teamId: publicIdRef("team").nullable(),
    startsAt: ts(),
    endsAt: ts(),
    venue: p.text(),
    eventId: publicIdRef("event").nullable(),
    lineupId: p.text().nullable(),
    status: p.text(),
    result: p.json<FixtureResult | null>().nullable(),
    scorers: p.json<Scorer[]>(),
    swims: p.json<GalaSwim[]>(),
    /** "athleteId:eventKey" of gala swims that were personal bests. */
    pbKeys: textArray(),
    /** "athleteId:eventKey:time" already fed to development (no double counting). */
    galaFed: textArray(),
    version: p.integer(),
    resultEnteredBy: publicIdRef("user").nullable(),
    resultEnteredAt: ts().nullable(),
  },
});

/**
 * Match Day: one entry of a fixture's event log (plan ai-full-scope §16). The score, minutes and
 * result follow from it; `noteText` is staff-only. Idempotent on (fixture, clientEventId).
 */
export const MatchEventRow = defineEntity({
  name: "MatchEventRow",
  tableName: "match_events",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("matchEvent"),
    ...tenantColumns(),
    fixtureId: publicIdRef("fixture"),
    kind: p.text(),
    minute: p.integer(),
    period: p.integer(),
    side: p.text().nullable(),
    athleteId: publicIdRef("athlete").nullable(),
    assistAthleteId: publicIdRef("athlete").nullable(),
    inAthleteId: publicIdRef("athlete").nullable(),
    outAthleteId: publicIdRef("athlete").nullable(),
    card: p.text().nullable(),
    onPitch: textArray(),
    noteText: p.text().nullable(),
    clientEventId: p.text(),
    recordedBy: publicIdRef("user"),
    recordedAt: ts(),
    voidedAt: ts().nullable(),
    voidedBy: publicIdRef("user").nullable(),
  },
});

/** A ladder: a standing order of players with its challenge-window rules. */
export const LadderRow = defineEntity({
  name: "LadderRow",
  tableName: "ladders",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("ladder"),
    ...tenantColumns(),
    name: p.text(),
    sportKey: p.text(),
    status: p.text(),
    rules: p.json<LadderRules>(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    version: p.integer(),
  },
});

/** A player's place on a ladder (1 = top). A player who left keeps the row, inactive. */
export const LadderPlayerRow = defineEntity({
  name: "LadderPlayerRow",
  tableName: "ladder_players",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("ladderPlayer"),
    ...tenantColumns(),
    ladderId: publicIdRef("ladder"),
    athleteId: publicIdRef("athlete"),
    position: p.integer(),
    active: p.boolean(),
    joinedAt: ts(),
    leftAt: ts().nullable(),
  },
});

/** One challenge: challenger (home) against a defender above them, and how it ended. */
export const LadderChallengeRow = defineEntity({
  name: "LadderChallengeRow",
  tableName: "ladder_challenges",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("ladderChallenge"),
    ...tenantColumns(),
    ladderId: publicIdRef("ladder"),
    challengerId: publicIdRef("ladderPlayer"),
    defenderId: publicIdRef("ladderPlayer"),
    challengerPosition: p.integer(),
    defenderPosition: p.integer(),
    status: p.text(),
    playBy: ts(),
    result: p.json<FixtureResult | null>().nullable(),
    winner: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    decidedBy: publicIdRef("user").nullable(),
    decidedAt: ts().nullable(),
    version: p.integer(),
  },
});

/**
 * L-C1 (ACA-1452, `match.scoreboardLink`): a public live scoreboard link for one match. The
 * token is never stored, only its SHA-256; the page shows counts and team names, never a person.
 */
export const ScoreboardLinkRow = defineEntity({
  name: "ScoreboardLinkRow",
  tableName: "scoreboard_links",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("scoreboardLink"),
    ...tenantColumns(),
    fixtureId: publicIdRef("fixture"),
    tokenHash: p.text(),
    showOpponent: p.boolean().default(false),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    expiresAt: ts(),
    revokedAt: ts().nullable(),
    revokedBy: publicIdRef("user").nullable(),
  },
});

/**
 * Global by design: resolves a public scoreboard token to its tenant before any tenant is set.
 * Holds no PII: the token's SHA-256, the link id, its tenant, expiry and revocation time.
 */
export const ScoreboardTokenRow = defineEntity({
  name: "ScoreboardTokenRow",
  tableName: "scoreboard_tokens",
  properties: {
    tokenHash: p.text().primary(),
    linkId: publicIdRef("scoreboardLink"),
    tenantId: publicIdRef("tenant"),
    expiresAt: ts(),
    revokedAt: ts().nullable(),
  },
});

export const ENTITIES = [
  CompTeamRow,
  CompAthleteRow,
  CompSquadRow,
  CompGuardianRow,
  CompetitionRow,
  EntryRow,
  FixtureRow,
  MatchEventRow,
  LadderRow,
  LadderPlayerRow,
  LadderChallengeRow,
  ScoreboardLinkRow,
  ScoreboardTokenRow,
];

export type LadderRec = InferEntity<typeof LadderRow>;
export type LadderPlayerRec = InferEntity<typeof LadderPlayerRow>;
export type LadderChallengeRec = InferEntity<typeof LadderChallengeRow>;

export type CompTeam = InferEntity<typeof CompTeamRow>;
export type Competition = InferEntity<typeof CompetitionRow>;
export type Entry = InferEntity<typeof EntryRow>;
export type FixtureRec = InferEntity<typeof FixtureRow>;
export type MatchEventRec = InferEntity<typeof MatchEventRow>;
export type ScoreboardLinkRec = InferEntity<typeof ScoreboardLinkRow>;
