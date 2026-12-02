/*
 * Wire types for competition, field-for-field with the @academorix/api `CompetitionApi`
 * contract (branded ids and literal unions widen to string; the FixtureResult union is one
 * object with optional parts). `platform/service-kit/__tests__/contracts.test.ts` checks the contract still fits these.
 * Never `undefined` in a union — Encore's schema has no such type (use `?:` or `| null`).
 */

export interface TeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
}

export interface ScorePairWire {
  home: number;
  away: number;
}

export interface SetScoreWire {
  home: number;
  away: number;
  tiebreak?: ScorePairWire | null;
}

/** `{ kind: "score", home, away, decider }` or `{ kind: "sets", sets }`. */
export interface FixtureResultWire {
  kind: string;
  home?: number;
  away?: number;
  decider?: ScorePairWire | null;
  sets?: SetScoreWire[];
}

export interface ScorerWire {
  athleteId: string;
  count: number;
}

export interface GalaSwimWire {
  eventKey: string;
  entryId: string;
  athleteId: string | null;
  swimmerName: string;
  timeS: number | null;
}

export interface FixtureSideWire {
  entryId: string;
  name: string;
  ours: boolean;
}

export interface FixtureViewWire {
  id: string;
  competitionId: string;
  round: number;
  roundLabel: string;
  homeEntryId: string;
  awayEntryId: string | null;
  startsAt: string;
  endsAt: string;
  venue: string;
  eventId: string | null;
  status: string;
  result: FixtureResultWire | null;
  version: number;
  resultEnteredBy: string | null;
  resultEnteredAt: string | null;
  competitionName: string;
  format: string;
  sportKey: string;
  home: FixtureSideWire;
  away: FixtureSideWire | null;
  ourSide: string | null;
  team: TeamRefWire | null;
  scoreLabel: string | null;
  outcome: string | null;
  canEnterResult: boolean;
}

export interface CompetitionRowWire {
  id: string;
  name: string;
  format: string;
  sportKey: string;
  seasonId: string;
  ageGroup: string;
  organiser: string;
  status: string;
  startsOn: string;
  endsOn: string | null;
  doubleRoundRobin: boolean;
  galaEvents: string[];
  updatedAt: string;
  entries: number;
  ourTeams: TeamRefWire[];
  fixtures: number;
  played: number;
  nextFixture: FixtureViewWire | null;
  ourPosition: number | null;
  canManage: boolean;
}

export interface CompetitionEntryViewWire {
  id: string;
  competitionId: string;
  name: string;
  teamId: string | null;
  seed: number | null;
  group: string | null;
  ours: boolean;
  team: TeamRefWire | null;
  withdrawn: boolean;
}

export interface StandingRowViewWire {
  entryId: string;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  for: number;
  against: number;
  diff: number;
  gamesFor: number;
  gamesAgainst: number;
  points: number;
  form: string[];
  firstPlaces: number;
  tied: boolean;
  name: string;
  ours: boolean;
  withdrawn: boolean;
}

export interface GalaEventWire {
  key: string;
  label: string;
}

export interface CompetitionDetailWire {
  competition: CompetitionRowWire;
  entries: CompetitionEntryViewWire[];
  rounds: { round: number; label: string; fixtures: FixtureViewWire[] }[];
  standings: StandingRowViewWire[] | null;
  rules: { points: string; tieBreakers: string[]; decider: string | null };
  galaEvents: GalaEventWire[];
}

export interface FixtureDetailWire extends FixtureViewWire {
  scorers: (ScorerWire & { name: string })[];
  swims: (GalaSwimWire & {
    place: number | null;
    points: number;
    formatted: string;
    pb: boolean;
  })[];
  roster: { athleteId: string; name: string; jersey: number | null }[];
  galaEvents: GalaEventWire[];
  scorerLabel: string | null;
  decider: string | null;
  lineupId: string | null;
  /** The caller may cancel or move this fixture (`competitions.manage`). */
  canManage: boolean;
}

export interface RecordedPersonalBestWire {
  athleteId: string;
  athleteName: string;
  testKey: string;
  value: number;
  formatted: string;
  previous: number | null;
  improvement: number | null;
}

export interface EnterResultOutcomeWire {
  fixture: FixtureDetailWire;
  personalBests: RecordedPersonalBestWire[];
}

// --- Match Day (plan ai-full-scope §16) ------------------------------------------------------------

/** One entry of a fixture's match log, as staff see it (names joined on read). */
export interface MatchEventWire {
  id: string;
  clientEventId: string;
  /** kickoff | goal | shot | substitution | card | injury_flag | period_end | full_time | note */
  kind: string;
  minute: number;
  period: number;
  /** goal / shot: ours | theirs */
  side: string | null;
  athleteId: string | null;
  athleteName: string | null;
  assistAthleteId: string | null;
  assistName: string | null;
  inAthleteId: string | null;
  inName: string | null;
  outAthleteId: string | null;
  outName: string | null;
  /** yellow | red */
  card: string | null;
  onPitch: string[];
  /** The coach's note (staff only; null for everyone else). */
  noteText: string | null;
  recordedAt: string;
  voidedAt: string | null;
}

/** One tap from the coach's device (ids only). */
export interface MatchEventInputWire {
  clientEventId: string;
  kind: string;
  minute: number;
  period: number;
  side?: string | null;
  athleteId?: string | null;
  assistAthleteId?: string | null;
  inAthleteId?: string | null;
  outAthleteId?: string | null;
  card?: string | null;
  onPitch?: string[];
  noteText?: string | null;
  /** When it was tapped on the device (ISO); the server's time when absent or in the future. */
  recordedAt?: string | null;
}

export interface MatchStateWire {
  ours: number;
  theirs: number;
  /** not_started | live | break | full_time */
  phase: string;
  period: number;
  minute: number;
}

export interface MatchLogWire {
  fixtureId: string;
  events: MatchEventWire[];
  state: MatchStateWire;
  /** The fixture's result version (full time confirms against it). */
  version: number;
  /** Full time was confirmed: the result is entered and the log is closed. */
  confirmed: boolean;
  /** The caller may record events (scorer permission on the team). */
  canRecord: boolean;
  /** The caller may confirm full time (results permission on the team). */
  canConfirm: boolean;
}

export interface MatchSyncWire extends MatchLogWire {
  /** clientEventIds the server holds now (new and already synced). */
  accepted: string[];
}

export interface MatchLiveGoalWire {
  side: string;
  minute: number;
  period: number;
  /** Families: only for their own child. */
  athleteId: string | null;
  name: string | null;
}

export interface MatchLiveChildWire {
  athleteId: string;
  name: string | null;
  onPitch: boolean;
  minutes: number;
  goals: number;
}

export interface MatchInjuryWire {
  athleteId: string;
  name: string | null;
  minute: number;
  period: number;
}

export interface FairMinutesRowWire {
  athleteId: string;
  name: string | null;
  minutes: number;
  target: number;
  short: number;
  atRisk: boolean;
  onPitch: boolean;
}

export interface FairMinutesWire {
  target: number;
  met: number;
  rows: FairMinutesRowWire[];
  behind: string[];
  suggestion: { inAthleteId: string; outAthleteId: string } | null;
}

/** The role-shaped live view (`role`: staff | family | medical). */
export interface MatchLiveWire {
  fixtureId: string;
  role: string;
  teamName: string;
  /** Staff only; families never get the other side's name. */
  opponent: string | null;
  state: MatchStateWire;
  goals: MatchLiveGoalWire[];
  /** Families: their own children in the squad. */
  children: MatchLiveChildWire[];
  /** Staff and medical staff only. */
  injuries: MatchInjuryWire[];
  /** Staff only: the whole log. */
  events: MatchEventWire[];
  /** Staff only, while `match.fairMinutes` is on. */
  fairMinutes: FairMinutesWire | null;
}

// --- ladders (2.34) --------------------------------------------------------------------------------

export interface LadderRulesWire {
  challengeRange: number;
  responseDays: number;
  rematchDays: number;
  maxOpen: number;
  onWin: string;
}

export interface LadderRowWire {
  id: string;
  name: string;
  sportKey: string;
  status: string;
  rules: LadderRulesWire;
  createdAt: string;
  version: number;
  players: number;
  openChallenges: number;
  /** The top player's name, null on an empty ladder. */
  leader: string | null;
  canManage: boolean;
}

export interface LadderPlayerWire {
  id: string;
  ladderId: string;
  athleteId: string;
  athleteName: string;
  position: number;
  joinedAt: string;
  /** The caller is this player or their guardian. */
  mine: boolean;
  played: number;
  won: number;
  /** Players this one may challenge right now, when the caller may challenge for them. */
  canChallenge: string[];
}

export interface LadderChallengeWire {
  id: string;
  ladderId: string;
  challengerId: string;
  defenderId: string;
  challengerName: string;
  defenderName: string;
  challengerPosition: number;
  defenderPosition: number;
  status: string;
  playBy: string;
  result: FixtureResultWire | null;
  winner: string | null;
  scoreLabel: string | null;
  createdAt: string;
  decidedAt: string | null;
  version: number;
  /** Past its play-by time and still open. */
  overdue: boolean;
  canEnterResult: boolean;
  canWithdraw: boolean;
}

export interface LadderDetailWire {
  ladder: LadderRowWire;
  players: LadderPlayerWire[];
  /** Open first, then the latest decided. */
  challenges: LadderChallengeWire[];
  canEnterResults: boolean;
}

// --- live scoreboard links (L-C1, ACA-1452; mirrored by packages/academorix/api/src/core/academy/match.ts) ---

/** One live link as the team's staff see it: never the token or its hash. */
export interface ScoreboardLinkWire {
  id: string;
  fixtureId: string;
  /** The other club's name is shown on the page. */
  showOpponent: boolean;
  createdAt: string;
  expiresAt: string;
  createdByYou: boolean;
}

/** A new link: the raw token and its page, returned this once. */
export interface ScoreboardLinkCreatedWire {
  token: string;
  url: string;
  link: ScoreboardLinkWire;
}

export interface PublicScoreboardGoalWire {
  side: "ours" | "theirs";
  minute: number;
  period: number;
}

/** What the public page shows: counts and team names only, never a person. */
export interface PublicScoreboardWire {
  teamName: string;
  /** The other club's name, only when the coach chose to show it. */
  opponent: string | null;
  sportKey: string;
  startsAt: string;
  /** Null when the team's age group hides scores in public. */
  ours: number | null;
  theirs: number | null;
  /** not_started | live | break | full_time */
  phase: string;
  period: number;
  minute: number;
  goals: PublicScoreboardGoalWire[];
  scoresHidden: boolean;
  /** When the link stops working. */
  expiresAt: string;
}
