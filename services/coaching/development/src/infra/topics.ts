import { Topic } from "encore.dev/pubsub";

/*
 * Events development publishes. Subscribers import only the Topic from here.
 */

/**
 * `development.card-updated` v1 — an assessment saved new player-card values for an
 * enrollment. people may mirror `values` onto its enrollment record (`attributes`); the
 * notifications service may tell the family ("New assessment"). No notes, no names.
 */
export interface CardUpdatedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  enrollmentId: string;
  athleteId: string;
  teamId: string;
  sportKey: string;
  seasonId: string | null;
  values: Record<string, number | string | boolean>;
  changed: string[];
  /** The card moved up a tier ("bronze" → "silver"), when it did. */
  evolvedTo: string | null;
  assessmentId: string;
  /** The athlete's own login, when they have one (notifications tells them too). */
  athleteUserId?: string | null;
  occurredAt: string;
}

export const cardUpdated = new Topic<CardUpdatedV1>("card-updated", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `development.award-issued` v1 — an award was issued (or revoked). Notifications tells the
 * athlete's guardians; nothing else leaves here (certificates are fetched through the API).
 */
export interface AwardIssuedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "issued" | "revoked";
  awardId: string;
  athleteId: string;
  templateName: string;
  level: string | null;
  occurredAt: string;
  /** Match Day: a milestone (first goal, 10 appearances, hat-trick): the apps celebrate it once. */
  celebration?: boolean;
  /**
   * Match milestones only (auto stories, plan ai-full-scope §17): the milestone kind
   * (first_goal | ten_appearances | hat_trick), the fixture and the team (id + scope path). Ids only.
   */
  milestone?: string | null;
  fixtureId?: string | null;
  teamId?: string | null;
  scopePath?: string | null;
}

export const awardIssued = new Topic<AwardIssuedV1>("award-issued", {
  deliveryGuarantee: "at-least-once",
});

// --- goals ----------------------------------------------------------------------------------------

/**
 * Who a goal notification may reach, resolved by development at publish time: the athlete's
 * own login (if any) and the coaches of the goal's team (read model from tenancy). Guardians
 * are resolved by notifications from its own guardian links. Never a goal's numbers or notes.
 */
export interface GoalAudienceV1 {
  athleteUserId: string | null;
  coachUserIds: string[];
}

/** `development.goal-proposed` v1 — an athlete or guardian proposed a goal; the coaches review it. */
export interface GoalProposedV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  teamId: string | null;
  title: string;
  proposedByRole: string;
  occurredAt: string;
}

export const goalProposed = new Topic<GoalProposedV1>("goal-proposed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `development.goal-status-changed` v1 — approved (→ active), declined, extended, dropped or
 * missed. `achieved` travels as `goal-achieved`.
 */
export interface GoalStatusChangedV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  title: string;
  kind: "approved" | "declined" | "extended" | "dropped" | "missed";
  from: string;
  to: string;
  dueDate: string;
  occurredAt: string;
}

export const goalStatusChanged = new Topic<GoalStatusChangedV1>("goal-status-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `development.goal-achieved` v1 — a goal was achieved: automatically (`by: "system"` — target
 * met by a result, an assessment, check-ins or attendance) or by the coach (milestones). The
 * "Goal achieved" award was granted in the same step.
 */
export interface GoalAchievedV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  title: string;
  type: string;
  by: "system" | "coach";
  awardId: string | null;
  occurredAt: string;
}

export const goalAchieved = new Topic<GoalAchievedV1>("goal-achieved", {
  deliveryGuarantee: "at-least-once",
});

/** `development.goal-due-soon` v1 — an active goal has 7 days left (published once, by the daily job). */
export interface GoalDueSoonV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  title: string;
  dueDate: string;
  occurredAt: string;
}

export const goalDueSoon = new Topic<GoalDueSoonV1>("goal-due-soon", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `development.goal-nudged` v1 — the daily job's positive nudge on an active goal (spec 057 V.44):
 * `check_in` every 2 weeks without a check-in, `nearly_there` once at 80 %. No numbers travel.
 */
export interface GoalNudgedV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  title: string;
  kind: "check_in" | "nearly_there";
  occurredAt: string;
}

export const goalNudged = new Topic<GoalNudgedV1>("goal-nudged", {
  deliveryGuarantee: "at-least-once",
});

/** `development.goal-cheered` v1 — a guardian cheered a goal; the athlete hears about it. */
export interface GoalCheeredV1 extends GoalAudienceV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  goalId: string;
  athleteId: string;
  title: string;
  cheerId: string;
  occurredAt: string;
}

export const goalCheered = new Topic<GoalCheeredV1>("goal-cheered", {
  deliveryGuarantee: "at-least-once",
});

// --- coach notes ---------------------------------------------------------------------------------

/**
 * `development.coach-note-shared` v1 — a coach note became visible to the family (written as
 * `family`, or shared later). notifications tells the athlete's guardians. `preview` is the
 * body's first ≤ 90 characters; no child name travels.
 */
export interface CoachNoteSharedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  noteId: string;
  athleteId: string;
  authorName: string;
  preview: string;
  occurredAt: string;
}

export const coachNoteShared = new Topic<CoachNoteSharedV1>("coach-note-shared", {
  deliveryGuarantee: "at-least-once",
});
