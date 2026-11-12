/*
 * Wire types for competition, field-for-field with the @academorix/api `CompetitionApi`
 * contract (branded ids and literal unions widen to string; the FixtureResult union is one
 * object with optional parts). `lib/contracts.test.ts` checks the contract still fits these.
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
