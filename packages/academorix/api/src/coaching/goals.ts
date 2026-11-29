/**
 * Goals — part of development (next to assessments, pathways and awards). Views carry the
 * server's decisions (`can`, `progress`, `numbersHidden`) so no screen recomputes a
 * permission, a pace or the junior-privacy rule.
 *
 * Served by the `development` Encore service (`/development/goals…`).
 */
import type {
  CommitmentKind,
  GoalDirection,
  GoalProgress,
  GoalRole,
  GoalSource,
  GoalStatus,
  GoalTarget,
  GoalType,
  GoalVisibility,
  Id,
  Iso,
  IsoDate,
  SportKey,
} from "@academorix/domain";

import type { TeamRef } from "../client";
import type { Idempotent } from "../core/idempotency";

/** What the viewer may do with this goal right now. */
export interface GoalCan {
  approve: boolean;
  decline: boolean;
  checkIn: boolean;
  /** A check-in may carry photos: `checkIn` and the minors photo-consent rule both allow it. */
  attachPhoto: boolean;
  cheer: boolean;
  confirmMilestone: boolean;
  extend: boolean;
  drop: boolean;
}

export interface GoalView {
  id: Id<"goal">;
  athleteId: Id<"athlete">;
  athleteName: string;
  teamId: Id<"team"> | null;
  teamName: string | null;
  sport: SportKey;
  type: GoalType;
  title: string;
  description: string | null;
  status: GoalStatus;
  source: GoalSource;
  /** Baseline / target are null when `numbersHidden`. */
  target: GoalTarget;
  /** "Passing", "20m sprint", "Attendance", "Home drills" — the target's name, never a number. */
  targetLabel: string;
  /** "20m sprint 3.6 → 3.2 s" — null when `numbersHidden` (or a milestone). */
  targetSummary: string | null;
  createdBy: Id<"user">;
  createdByName: string;
  /** The role `createdBy` acted in. */
  role: GoalRole;
  approvedBy: Id<"user"> | null;
  approvedByName: string | null;
  /** The window start (approval, or creation for coach-set goals). */
  startedOn: IsoDate;
  dueDate: IsoDate;
  createdAt: Iso;
  achievedAt: Iso | null;
  /** Why the coach declined / dropped it. */
  reason: string | null;
  visibility: GoalVisibility;
  progress: GoalProgress;
  /** Under the academy's `hideNumbersUnderAge` for athlete / family viewers: bars only. */
  numbersHidden: boolean;
  checkIns: number;
  cheers: number;
  can: GoalCan;
}

export interface GoalHistoryPoint {
  at: Iso;
  /** null when numbers are hidden. */
  value: number | null;
  pct: number;
  source: "baseline" | "assessment" | "test" | "attendance" | "checkin" | "milestone";
}

/** A check-in photo: a signed URL (5 minutes) minted per read; null while the virus scan runs. */
export interface GoalCheckInPhoto {
  fileId: Id<"file">;
  url: string | null;
}

export interface GoalCheckInView {
  id: Id<"goalCheckIn">;
  date: IsoDate;
  /** null when numbers are hidden or none was given. */
  value: number | null;
  note: string | null;
  /** Empty when there are none, or while photo consent is missing for a minor. */
  photos: readonly GoalCheckInPhoto[];
  /** The check-in has photos that the minors photo-consent rule keeps unseen for now. */
  photosWithheld: boolean;
  byName: string;
  byRole: "athlete" | "coach";
  createdAt: Iso;
}

export interface GoalCheerView {
  id: Id<"goalCheer">;
  message: string;
  byName: string;
  createdAt: Iso;
}

/** One line of the goal's own timeline (proposed, approved, extended, achieved…). */
export interface GoalEventView {
  at: Iso;
  kind:
    | "proposed"
    | "created"
    | "approved"
    | "declined"
    | "extended"
    | "dropped"
    | "achieved"
    | "missed";
  byName: string;
  note: string | null;
}

export interface GoalDetail extends GoalView {
  history: readonly GoalHistoryPoint[];
  checkInList: readonly GoalCheckInView[];
  cheerList: readonly GoalCheerView[];
  timeline: readonly GoalEventView[];
}

export interface AthleteGoals {
  athleteId: Id<"athlete">;
  athleteName: string;
  age: number;
  numbersHidden: boolean;
  /** The academy's active-goal limit. */
  limit: number;
  activeCount: number;
  /** Active and proposed, the ones to work on. */
  current: readonly GoalView[];
  /** Achieved, missed, dropped, declined — newest first. */
  past: readonly GoalView[];
  can: {
    /** The athlete, or a guardian of an under-12. */
    propose: boolean;
    /** The athlete's coaches / staff with `goals.manage`: created active. */
    create: boolean;
  };
}

export interface GoalOptionAttribute {
  key: string;
  label: string;
  max: number | null;
  /** The athlete's current card level; null when unassessed or numbers are hidden. */
  current: number | null;
}

export interface GoalOptionMetric {
  key: string;
  label: string;
  unit: string;
  direction: GoalDirection;
  /** The athlete's latest result; null when none or numbers are hidden. */
  latest: number | null;
}

/** What the create / propose sheet offers for one athlete. */
export interface GoalOptions {
  athleteId: Id<"athlete">;
  sport: SportKey;
  teamId: Id<"team"> | null;
  numbersHidden: boolean;
  defaultDueDate: IsoDate;
  attributes: readonly GoalOptionAttribute[];
  metrics: readonly GoalOptionMetric[];
  commitments: readonly CommitmentKind[];
  /** "active" for coaches, "proposed" for the athlete / guardian. */
  startsAs: "active" | "proposed";
}

export interface TeamGoalsOverview {
  /** null = every team the viewer covers. */
  team: TeamRef | null;
  counts: Readonly<Record<GoalStatus, number>>;
  behind: number;
  dueSoon: number;
  /** Proposals waiting for a coach, oldest first. */
  proposals: readonly GoalView[];
  behindGoals: readonly GoalView[];
  dueSoonGoals: readonly GoalView[];
  /** Achieved in the last 30 days. */
  recentlyAchieved: readonly GoalView[];
  /** Counts by settled date: the last 30 days (`value`) and the 30 before (`previous`). */
  settled: {
    achieved: { value: number; previous: number };
    missed: { value: number; previous: number };
  };
}

export interface GoalSettingsView {
  goalLimit: number;
  /** Owners and admins (`goals.settings`). */
  canManage: boolean;
}

export interface GoalDraftInput {
  athleteId: Id<"athlete">;
  teamId?: Id<"team"> | null;
  type: GoalType;
  title: string;
  description?: string | null;
  target: GoalTarget;
  /** Omitted: the current term / season end. */
  dueDate?: IsoDate | null;
  /** Only coaches may pass `suggested` (a pre-filled suggestion they accepted). */
  source?: GoalSource | null;
}

export interface GoalsApi {
  /** The athlete, their guardians, the coaches of their teams, academy staff. */
  athleteGoals(athleteId: Id<"athlete">): Promise<AthleteGoals>;
  goal(goalId: Id<"goal">): Promise<GoalDetail>;
  goalOptions(athleteId: Id<"athlete">): Promise<GoalOptions>;
  /** Staff: counts, proposals to review, behind and due soon — for a team or all they cover. */
  teamGoals(query?: { teamId?: Id<"team"> | null }): Promise<TeamGoalsOverview>;
  /** Coaches create `active`; the athlete and guardians of under-12s create `proposed`. */
  createGoal(input: Idempotent & GoalDraftInput): Promise<GoalDetail>;
  /** Approve (blocked at the active-goal limit) or decline with a reason. */
  decideGoal(
    input: Idempotent & {
      goalId: Id<"goal">;
      decision: "approve" | "decline";
      reason?: string | null;
    },
  ): Promise<GoalDetail>;
  /** The athlete, or a coach on their behalf. May auto-achieve a check-in commitment. */
  checkInGoal(
    input: Idempotent & {
      goalId: Id<"goal">;
      date: IsoDate;
      value?: number | null;
      note?: string | null;
      /**
       * Up to `GOAL_CHECK_IN_MAX_PHOTOS` of the caller's own `goal_photo` uploads
       * (`useFileUpload`); only where `can.attachPhoto` is true.
       */
      photoFileIds?: readonly Id<"file">[];
    },
  ): Promise<GoalDetail>;
  /** Guardians only — a short encouragement (no replies, no DMs). */
  cheerGoal(input: Idempotent & { goalId: Id<"goal">; message: string }): Promise<GoalDetail>;
  confirmMilestone(input: Idempotent & { goalId: Id<"goal"> }): Promise<GoalDetail>;
  extendGoal(
    input: Idempotent & { goalId: Id<"goal">; dueDate: IsoDate; reason?: string | null },
  ): Promise<GoalDetail>;
  dropGoal(input: Idempotent & { goalId: Id<"goal">; reason: string }): Promise<GoalDetail>;
  goalSettings(): Promise<GoalSettingsView>;
  saveGoalSettings(input: Idempotent & { goalLimit: number }): Promise<GoalSettingsView>;
}
