/**
 * Fixture adapters for squads module (M3): teams, rosters, private sessions, matches.
 * All data is fake. Never PII.
 */
import type { Id, Iso } from "@academorix/domain";

// --- Teams ---------------------------------------------------------------------------

export interface TeamFixture {
  id: Id<"team">;
  scopeId: Id<"scope">;
  name: string;
  sportKey: "football" | "swimming" | "tennis" | "basketball" | "karate";
  ageGroup: string | null;
  level: string;
  status: "active" | "inactive" | "archived";
  capacity: {
    maxAthletes: number | null;
    maxTrialists: number | null;
    minAttendance: number | null;
  };
  coachStaffIds: Id<"staff">[];
}

export const TEAMS: readonly TeamFixture[] = [
  {
    id: "tea_u12_football" as Id<"team">,
    scopeId: "scp_u12_football" as Id<"scope">,
    name: "U12 Football",
    sportKey: "football",
    ageGroup: "U12",
    level: "Development",
    status: "active",
    capacity: {
      maxAthletes: 20,
      maxTrialists: 3,
      minAttendance: 8,
    },
    coachStaffIds: ["stf_coach_1" as Id<"staff">, "stf_coach_2" as Id<"staff">],
  },
  {
    id: "tea_u14_basketball" as Id<"team">,
    scopeId: "scp_u14_basketball" as Id<"scope">,
    name: "U14 Basketball",
    sportKey: "basketball",
    ageGroup: "U14",
    level: "Elite",
    status: "active",
    capacity: {
      maxAthletes: 15,
      maxTrialists: 2,
      minAttendance: 5,
    },
    coachStaffIds: ["stf_coach_3" as Id<"staff">],
  },
  {
    id: "tea_swim_squad" as Id<"team">,
    scopeId: "scp_swim_squad" as Id<"scope">,
    name: "Swim Squad",
    sportKey: "swimming",
    ageGroup: null,
    level: "Performance",
    status: "active",
    capacity: {
      maxAthletes: null,
      maxTrialists: 5,
      minAttendance: null,
    },
    coachStaffIds: ["stf_coach_4" as Id<"staff">],
  },
] as const;

// --- Rosters ---------------------------------------------------------------------------

export interface RosterMemberFixture {
  teamId: Id<"team">;
  athleteId: Id<"athlete">;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  role: "captain" | "vice_captain" | "trialist" | "member";
  position: string | null;
  jerseyNumber: number | null;
  eligibility: "eligible" | "ineligible" | "pending";
}

export const ROSTER: readonly RosterMemberFixture[] = [
  {
    teamId: "tea_u12_football" as Id<"team">,
    athleteId: "ath_1" as Id<"athlete">,
    firstName: "Ahmed",
    lastName: "Hassan",
    dateOfBirth: "2012-03-15",
    role: "captain",
    position: "MID",
    jerseyNumber: 10,
    eligibility: "eligible",
  },
  {
    teamId: "tea_u12_football" as Id<"team">,
    athleteId: "ath_2" as Id<"athlete">,
    firstName: "Omar",
    lastName: "Al-Mansouri",
    dateOfBirth: "2012-07-22",
    role: "member",
    position: "DEF",
    jerseyNumber: 4,
    eligibility: "eligible",
  },
  {
    teamId: "tea_u12_football" as Id<"team">,
    athleteId: "ath_3" as Id<"athlete">,
    firstName: "Khalid",
    lastName: "Ibrahim",
    dateOfBirth: "2012-11-08",
    role: "trialist",
    position: "FWD",
    jerseyNumber: null,
    eligibility: "pending",
  },
  {
    teamId: "tea_u14_basketball" as Id<"team">,
    athleteId: "ath_4" as Id<"athlete">,
    firstName: "Fatima",
    lastName: "Al-Rashid",
    dateOfBirth: "2010-05-20",
    role: "captain",
    position: "PG",
    jerseyNumber: 11,
    eligibility: "eligible",
  },
  {
    teamId: "tea_swim_squad" as Id<"team">,
    athleteId: "ath_5" as Id<"athlete">,
    firstName: "Layla",
    lastName: "Khan",
    dateOfBirth: "2011-09-14",
    role: "member",
    position: null,
    jerseyNumber: null,
    eligibility: "eligible",
  },
] as const;

// --- Private sessions ---------------------------------------------------------------------------

export interface PrivateSessionFixture {
  id: Id<"event">;
  teamId: Id<"team">;
  type: "1on1" | "small_group" | "make_up";
  status: "draft" | "pending_payment" | "confirmed" | "completed" | "cancelled" | "no_show";
  athleteIds: Id<"athlete">[];
  coachStaffId: Id<"staff">;
  resourceId: Id<"resource"> | null;
  startsAt: Iso;
  endsAt: Iso;
  notes: string | null;
}

export const PRIVATE_SESSIONS: readonly PrivateSessionFixture[] = [
  {
    id: "evt_private_1" as Id<"event">,
    teamId: "tea_u12_football" as Id<"team">,
    type: "1on1",
    status: "confirmed",
    athleteIds: ["ath_1" as Id<"athlete">],
    coachStaffId: "stf_coach_1" as Id<"staff">,
    resourceId: "res_pitch_1" as Id<"resource">,
    startsAt: "2024-01-20T14:00:00Z",
    endsAt: "2024-01-20T15:00:00Z",
    notes: "Focus on shooting technique",
  },
  {
    id: "evt_private_2" as Id<"event">,
    teamId: "tea_swim_squad" as Id<"team">,
    type: "small_group",
    status: "pending_payment",
    athleteIds: ["ath_5" as Id<"athlete">, "ath_6" as Id<"athlete">],
    coachStaffId: "stf_coach_4" as Id<"staff">,
    resourceId: "res_pool_1" as Id<"resource">,
    startsAt: "2024-01-22T16:00:00Z",
    endsAt: "2024-01-22T17:30:00Z",
    notes: null,
  },
] as const;

// --- Matches ---------------------------------------------------------------------------

export interface MatchFixture {
  id: Id<"event">;
  teamId: Id<"team">;
  competitionId: Id<"competition"> | null;
  round: number | null;
  opponent: string | null;
  homeAway: "home" | "away" | null;
  venue: string;
  startsAt: Iso;
  endsAt: Iso;
  status: "scheduled" | "live" | "completed" | "postponed" | "cancelled";
  result: {
    ours: number;
    theirs: number;
    outcome: "win" | "loss" | "draw";
  } | null;
}

export const MATCHES: readonly MatchFixture[] = [
  {
    id: "evt_match_1" as Id<"event">,
    teamId: "tea_u12_football" as Id<"team">,
    competitionId: "cmp_league_1" as Id<"competition">,
    round: 5,
    opponent: "Dubai Youth Club",
    homeAway: "home",
    venue: "Main Pitch",
    startsAt: "2024-01-25T18:00:00Z",
    endsAt: "2024-01-25T19:30:00Z",
    status: "completed",
    result: {
      ours: 3,
      theirs: 1,
      outcome: "win",
    },
  },
  {
    id: "evt_match_2" as Id<"event">,
    teamId: "tea_u14_basketball" as Id<"team">,
    competitionId: null,
    round: null,
    opponent: "Sharjah Academy",
    homeAway: "away",
    venue: "Sharjah Sports Hall",
    startsAt: "2024-01-28T15:00:00Z",
    endsAt: "2024-01-28T16:30:00Z",
    status: "scheduled",
    result: null,
  },
] as const;

// --- Match events ---------------------------------------------------------------------------

export interface MatchEventFixture {
  id: string;
  matchId: Id<"event">;
  kind: "goal" | "card" | "substitution";
  clockSeconds: number;
  athleteId: Id<"athlete">;
  relatedAthleteId?: Id<"athlete">;
  cardType?: "yellow" | "red" | "second_yellow";
  goalType?: "penalty" | "free_kick" | "open_play" | "own_goal";
}

export const MATCH_EVENTS: readonly MatchEventFixture[] = [
  {
    id: "me_1",
    matchId: "evt_match_1" as Id<"event">,
    kind: "goal",
    clockSeconds: 1230,
    athleteId: "ath_1" as Id<"athlete">,
    goalType: "open_play",
  },
  {
    id: "me_2",
    matchId: "evt_match_1" as Id<"event">,
    kind: "goal",
    clockSeconds: 2400,
    athleteId: "ath_2" as Id<"athlete">,
    goalType: "penalty",
  },
  {
    id: "me_3",
    matchId: "evt_match_1" as Id<"event">,
    kind: "substitution",
    clockSeconds: 2700,
    athleteId: "ath_2" as Id<"athlete">,
    relatedAthleteId: "ath_3" as Id<"athlete">,
  },
] as const;

// --- Make-up credits ---------------------------------------------------------------------------

export interface MakeUpCreditFixture {
  id: Id<"creditGrant">;
  athleteId: Id<"athlete">;
  originalEventId: Id<"event">;
  grantedAt: Iso;
  usedAt: Iso | null;
  usedForEventId: Id<"event"> | null;
  expiresAt: Iso;
}

export const MAKE_UP_CREDITS: readonly MakeUpCreditFixture[] = [
  {
    id: "wcg_credit_1" as Id<"creditGrant">,
    athleteId: "ath_1" as Id<"athlete">,
    originalEventId: "evt_session_missed" as Id<"event">,
    grantedAt: "2024-01-10T10:00:00Z",
    usedAt: null,
    usedForEventId: null,
    expiresAt: "2024-04-10T00:00:00Z",
  },
] as const;

// --- Attendance ---------------------------------------------------------------------------

export interface AttendanceRecordFixture {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  status: "present" | "late" | "absent" | "excused" | "pending";
  markedBy: Id<"user"> | null;
  markedAt: Iso | null;
}

export const ATTENDANCE_RECORDS: readonly AttendanceRecordFixture[] = [
  {
    eventId: "evt_training_1" as Id<"event">,
    athleteId: "ath_1" as Id<"athlete">,
    status: "present",
    markedBy: "stf_coach_1" as Id<"user">,
    markedAt: "2024-01-15T16:05:00Z",
  },
  {
    eventId: "evt_training_1" as Id<"event">,
    athleteId: "ath_2" as Id<"athlete">,
    status: "late",
    markedBy: "stf_coach_1" as Id<"user">,
    markedAt: "2024-01-15T16:20:00Z",
  },
  {
    eventId: "evt_training_1" as Id<"event">,
    athleteId: "ath_3" as Id<"athlete">,
    status: "absent",
    markedBy: null,
    markedAt: null,
  },
] as const;

// --- Standings ---------------------------------------------------------------------------

export interface StandingRowFixture {
  entryId: Id<"competitionEntry">;
  position: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  for: number;
  against: number;
  diff: number;
  points: number;
  form: ("W" | "D" | "L")[];
  tied: boolean;
}

export const STANDINGS: readonly StandingRowFixture[] = [
  {
    entryId: "cen_team_1" as Id<"competitionEntry">,
    position: 1,
    played: 5,
    won: 4,
    drawn: 1,
    lost: 0,
    for: 12,
    against: 3,
    diff: 9,
    points: 13,
    form: ["W", "W", "D", "W", "W"],
    tied: false,
  },
  {
    entryId: "cen_team_2" as Id<"competitionEntry">,
    position: 2,
    played: 5,
    won: 3,
    drawn: 2,
    lost: 0,
    for: 10,
    against: 4,
    diff: 6,
    points: 11,
    form: ["W", "D", "W", "W", "D"],
    tied: false,
  },
] as const;
