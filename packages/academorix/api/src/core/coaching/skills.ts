import type { Id, Iso, SkillAttemptStatus, SkillResultFlag } from "@academorix/domain";

import type { Idempotent } from "../idempotency";
import type { VideoProcessedIn } from "../vision/video";

/*
 * Skills challenges counted from a phone video (AI scope wave 2; services/vision/video-analysis
 * `skills-*.ts`). Every endpoint answers not_found while `video.skillsChallenges` is off. The
 * server applies the leaderboard privacy rule: a family sees their own child and anonymous ranks
 * (a first name only when the academy shows names AND that child has consent); coaches see the
 * whole team. Never a frame, a keypoint, a face or a URL to the clip.
 */

export interface SkillOwnAthlete {
  athleteId: Id<"athlete">;
  firstName: string;
}

export interface SkillTeamView {
  id: Id<"team">;
  name: string;
  sportKey: string;
  coach: boolean;
  own: readonly SkillOwnAthlete[];
  openChallenges: number;
}

export interface SkillChallengeView {
  id: Id<"skillChallenge">;
  teamId: Id<"team">;
  sportKey: string;
  /** A `SKILL_CHALLENGE_KINDS` key; label it with `skillLabelKey(sportKey, kind)`. */
  kind: string;
  unit: "count" | "s";
  better: "higher" | "lower";
  windowS: number | null;
  note: string | null;
  status: "open" | "closed";
  closesAt: Iso | null;
  createdAt: Iso;
  attempts: number;
  ranked: number;
  toReview: number;
}

export interface SkillAttemptView {
  id: Id<"skillAttempt">;
  challengeId: Id<"skillChallenge">;
  athleteId: Id<"athlete">;
  athleteName: string;
  status: SkillAttemptStatus;
  clipState: "none" | "stored" | "purged";
  value: number | null;
  confidence: number | null;
  flags: readonly SkillResultFlag[];
  durationS: number | null;
  createdAt: Iso;
  scoredAt: Iso | null;
  retentionUntil: Iso | null;
  canDelete: boolean;
  /** Server-set: made by the demo engine, not from the video. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the clip was scored. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
}

export interface SkillBoardRow {
  rank: number;
  value: number;
  at: Iso;
  athleteId: Id<"athlete"> | null;
  name: string | null;
  own: boolean;
}

export interface SkillChallengeDetail {
  challenge: SkillChallengeView;
  team: { id: Id<"team">; name: string; sportKey: string };
  coach: boolean;
  showNames: boolean;
  leaderboard: readonly SkillBoardRow[];
  /** Server-set: the leaderboard ranks a score the demo engine made. Show `SampleResultNotice`. */
  sample: boolean;
  /** Server-set: where the scores the leaderboard ranks were processed. Show `ProcessedInNotice`. */
  processedIn: VideoProcessedIn;
  attempts: readonly SkillAttemptView[];
  recorders: readonly { athleteId: Id<"athlete">; firstName: string; consented: boolean }[];
}

export interface SkillTeamChallenges {
  team: { id: Id<"team">; name: string; sportKey: string };
  coach: boolean;
  catalogue: readonly string[];
  challenges: readonly SkillChallengeView[];
}

export interface SkillUploadStart {
  fileId: Id<"file">;
  uploadId: string;
  partSize: number;
  parts: readonly { partNumber: number; url: string; sizeBytes: number }[];
  /** The Doha bucket's one resumable session instead of parts; kept in memory only. */
  resumable?: { url: string; chunkBytes: number };
  expiresAt: Iso;
}

export interface SkillsApi {
  /** The teams the caller coaches and the teams their own athletes play on. */
  skillTeams(): Promise<readonly SkillTeamView[]>;
  teamSkillChallenges(teamId: Id<"team">): Promise<SkillTeamChallenges>;
  /** The team's coach sets a challenge (a kind the team's sport offers). */
  createSkillChallenge(
    input: Idempotent & {
      teamId: Id<"team">;
      kind: string;
      note?: string | null;
      closesAt?: Iso | null;
    },
  ): Promise<SkillChallengeView>;
  closeSkillChallenge(
    input: Idempotent & { id: Id<"skillChallenge"> },
  ): Promise<SkillChallengeView>;
  skillChallenge(id: Id<"skillChallenge">): Promise<SkillChallengeDetail>;
  /** A guardian (their child) or an adult athlete (themself) starts an attempt. */
  startSkillAttempt(
    input: Idempotent & { id: Id<"skillChallenge">; athleteId: Id<"athlete"> },
  ): Promise<SkillAttemptView>;
  requestSkillUpload(
    input: Idempotent & {
      id: Id<"skillAttempt">;
      name: string;
      mime: string;
      sizeBytes: number;
      durationS: number;
    },
  ): Promise<SkillUploadStart>;
  /** Every part is up: the clip is scored (the local fake runner before the video DPIA). */
  skillUploaded(input: Idempotent & { id: Id<"skillAttempt"> }): Promise<SkillAttemptView>;
  /** The coach accepts an uncertain attempt or rejects one. */
  reviewSkillAttempt(
    input: Idempotent & { id: Id<"skillAttempt">; decision: "accept" | "reject" },
  ): Promise<SkillAttemptView>;
  deleteSkillAttempt(input: Idempotent & { id: Id<"skillAttempt"> }): Promise<{ ok: boolean }>;
}

/** An attempt is still being scored: poll the challenge until it settles. */
export const skillChallengeSettling = (
  detail: Pick<SkillChallengeDetail, "attempts"> | undefined,
): boolean => !!detail?.attempts.some((attempt) => attempt.status === "processing");
