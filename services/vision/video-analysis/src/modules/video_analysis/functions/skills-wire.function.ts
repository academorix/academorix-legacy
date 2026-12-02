/*
 * Skills challenges on the wire (mirrored by packages/academorix/api/src/core/coaching/skills.ts). Counts and
 * times with their confidence, ids and the names the leaderboard rule allows: never a frame, a
 * keypoint, a face, a URL to the clip, or another family's child's id or last name.
 */

export interface SkillOwnAthleteWire {
  athleteId: string;
  firstName: string;
}

export interface SkillTeamWire {
  id: string;
  name: string;
  sportKey: string;
  /** May set and manage challenges (the team's coach). */
  coach: boolean;
  /** The caller's own athletes on the team (children; themself when 18 or over). */
  own: SkillOwnAthleteWire[];
  openChallenges: number;
}

export interface SkillChallengeWire {
  id: string;
  teamId: string;
  sportKey: string;
  /** A SKILL_CHALLENGE_KINDS key; the apps label it with `skillLabelKey(sportKey, kind)`. */
  kind: string;
  unit: "count" | "s";
  better: "higher" | "lower";
  windowS: number | null;
  note: string | null;
  /** open | closed (a closed challenge, or one past `closesAt`, takes no attempts). */
  status: string;
  closesAt: string | null;
  createdAt: string;
  /** Counted attempts (coaches: the team's; families: their own athletes'). */
  attempts: number;
  /** Athletes on the leaderboard. */
  ranked: number;
  /** Coaches: attempts waiting for their check. */
  toReview: number;
}

export interface SkillAttemptWire {
  id: string;
  challengeId: string;
  athleteId: string;
  /** Coaches see the full name; families their own child's first name. */
  athleteName: string;
  /** awaiting_upload | processing | scored | needs_review | rejected | failed */
  status: string;
  /** none | stored | purged — the raw clip, never downloadable. */
  clipState: string;
  value: number | null;
  confidence: number | null;
  /** SKILL_RESULT_FLAGS the worker raised (why a coach checks it). */
  flags: string[];
  durationS: number | null;
  createdAt: string;
  scoredAt: string | null;
  retentionUntil: string | null;
  /** The recorder (or their family) or the coach may delete it. */
  canDelete: boolean;
  /**
   * Scored by the demo engine, not from the clip (`sample-result.ts`): the apps show "Sample
   * result". Server-set from the runner that scored it; a client never works it out.
   */
  sample: boolean;
  /**
   * Where the clip was scored (`processing-place.ts`): the succeeded job that scored it, Doha, the
   * EU or the US; null for the demo engine or before it was scored. The apps say "Analysed on secure
   * servers in the EU" (or "in the US") from it; never worked out by a client.
   */
  processedIn: "doha" | "eu" | "us" | null;
}

export interface SkillBoardRowWire {
  rank: number;
  value: number;
  at: string;
  /** Coaches and the family's own child only; null for every other row a family sees. */
  athleteId: string | null;
  /** Full name for coaches; a first name for the own child or a named, consented row. */
  name: string | null;
  own: boolean;
}

export interface SkillChallengeDetailWire {
  challenge: SkillChallengeWire;
  team: { id: string; name: string; sportKey: string };
  coach: boolean;
  /** The academy shows names to families (only consented children are named). */
  showNames: boolean;
  leaderboard: SkillBoardRowWire[];
  /** The leaderboard ranks at least one score the demo engine made ("Sample result"). */
  sample: boolean;
  /**
   * Where the scores the leaderboard ranks were processed: the farthest from Doha of them (see
   * `SkillAttemptWire.processedIn`); null when none was scored on a real job.
   */
  processedIn: "doha" | "eu" | "us" | null;
  /** Coaches: every attempt; families: their own athletes' attempts. */
  attempts: SkillAttemptWire[];
  /** The caller's own athletes who may record (video analysis consent); others are listed apart. */
  recorders: { athleteId: string; firstName: string; consented: boolean }[];
}

export interface SkillTeamChallengesWire {
  team: { id: string; name: string; sportKey: string };
  coach: boolean;
  /** Coaches: the kinds this sport offers (from `sport()` through `skillChallengesFor`). */
  catalogue: string[];
  challenges: SkillChallengeWire[];
}

export interface SkillUploadStartWire {
  fileId: string;
  uploadId: string;
  partSize: number;
  parts: { partNumber: number; url: string; sizeBytes: number }[];
  /** The Doha bucket's one resumable session (then `parts` is empty); keep it in memory only. */
  resumable?: { url: string; chunkBytes: number };
  expiresAt: string;
}
