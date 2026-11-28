/*
 * Media day (MD-5, ACA-1101): the review of a studio portrait. A coach reviews it first; then the
 * athlete's own guardian (an adult athlete for themselves) approves or declines it. The pure half, no
 * I/O: the service's review endpoints load the job, ask the people service who the caller is to the
 * athlete and the safety service for the consents, and hand the answers to `decidePortraitReview`;
 * a surface shows the words and buttons the server's answer allows (`portraitReviewActionsFor`).
 *
 * Rules:
 *   - Only a portrait that was made and passed the likeness, age and kit checks (MD-4) is reviewed:
 *     it starts `awaiting_coach` (`initialPortraitReviewStatus`). A refused or failed one never is.
 *   - `awaiting_coach -> awaiting_family` (the coach passes it) or `-> coach_returned` (the coach
 *     sends it back, with a closed reason code: never free text about a child's face).
 *   - `awaiting_family -> approved | declined`; an approval can be taken back later
 *     (`approved -> declined`). `coach_returned` and `declined` are final for that portrait: its
 *     image and the provider's copy go (`portraitReviewDrops`); a new portrait is a new job.
 *   - The coach step: whoever the server says may review this athlete's portraits as staff
 *     (`canCoachReview`, its own permission check, never recomputed here). A borderline check (MD-4
 *     flag) must be acknowledged one by one before the coach can pass it.
 *   - The family step: for a child, only one of the child's own guardians; for an adult athlete
 *     (18+), only the athlete. Staff cannot approve for a family, and a guardian cannot approve
 *     another family's child.
 *   - Families never see a portrait the coach has not passed: for a family, a portrait still with
 *     the coach (or sent back) does not exist (`not_found`, no existence leak).
 *   - Passing or approving needs the AI portrait consent standing at that moment (`aiPortrait`) and
 *     the AI-made mark (MD-6). Sending back and declining are always allowed: removing a child's
 *     image never waits on a consent.
 *   - Use: an approved portrait with the consent standing may be shown inside the academy (the
 *     athlete's profile, card and family app). Public use (website, social, print outside the
 *     academy) also needs a current Marketing consent (`portraitUseFor`).
 *   - The audit line carries ids, status words, a reason code and counts: never a name, a file id, a
 *     score or an image.
 */

/** Where a portrait stands in its review. */
export const PORTRAIT_REVIEW_STATUSES = [
  "awaiting_coach",
  "coach_returned",
  "awaiting_family",
  "approved",
  "declined",
] as const;

export type PortraitReviewStatus = (typeof PORTRAIT_REVIEW_STATUSES)[number];

/** What a reviewer can do. */
export const PORTRAIT_REVIEW_ACTIONS = [
  "coach_approve",
  "coach_return",
  "family_approve",
  "family_decline",
] as const;

export type PortraitReviewAction = (typeof PORTRAIT_REVIEW_ACTIONS)[number];

/** Why a coach sends a portrait back: closed codes only, translated by every client. */
export const PORTRAIT_RETURN_REASONS = [
  "likeness",
  "age_look",
  "kit",
  "light_or_background",
  "other",
] as const;

export type PortraitReturnReason = (typeof PORTRAIT_RETURN_REASONS)[number];

/**
 * The step each action takes: the verb of the matching `portrait.<step>` audit action and the
 * `media_day_portrait` analytics step, so the log and the counts read alike.
 */
export type PortraitReviewStep = "coach_approved" | "coach_returned" | "approved" | "declined";

export const PORTRAIT_REVIEW_STEP: Readonly<Record<PortraitReviewAction, PortraitReviewStep>> = {
  coach_approve: "coach_approved",
  coach_return: "coach_returned",
  family_approve: "approved",
  family_decline: "declined",
};

const MOVES: Readonly<
  Record<PortraitReviewAction, { from: readonly PortraitReviewStatus[]; to: PortraitReviewStatus }>
> = {
  coach_approve: { from: ["awaiting_coach"], to: "awaiting_family" },
  coach_return: { from: ["awaiting_coach"], to: "coach_returned" },
  family_approve: { from: ["awaiting_family"], to: "approved" },
  family_decline: { from: ["awaiting_family", "approved"], to: "declined" },
};

/** Statuses a family can see: the coach has passed the portrait. */
const FAMILY_VISIBLE: ReadonlySet<PortraitReviewStatus> = new Set([
  "awaiting_family",
  "approved",
  "declined",
]);

/** Statuses whose image is gone (sent back or declined): nothing is ever signed for them. */
const DROPPED: ReadonlySet<PortraitReviewStatus> = new Set(["coach_returned", "declined"]);

export const isPortraitReviewStatus = (s: unknown): s is PortraitReviewStatus =>
  typeof s === "string" && (PORTRAIT_REVIEW_STATUSES as readonly string[]).includes(s);

export const isPortraitReturnReason = (s: unknown): s is PortraitReturnReason =>
  typeof s === "string" && (PORTRAIT_RETURN_REASONS as readonly string[]).includes(s);

/** Can a portrait move from one review status to another (by any action)? */
export function canMovePortraitReview(
  from: PortraitReviewStatus,
  to: PortraitReviewStatus,
): boolean {
  return Object.values(MOVES).some((m) => m.to === to && m.from.includes(from));
}

/**
 * The review status a job starts with once it is made: `awaiting_coach` for a succeeded job whose
 * checks passed, otherwise null (it is never reviewed and never shown).
 */
export function initialPortraitReviewStatus(job: {
  status: string;
  checks: "pass" | "refuse" | null | undefined;
}): PortraitReviewStatus | null {
  return job.status === "succeeded" && job.checks === "pass" ? "awaiting_coach" : null;
}

/** Who the caller is to the athlete: the server's answers, never recomputed on a client. */
export interface PortraitReviewer {
  userId: string;
  /** May review this athlete's portraits as staff (the service's permission and reach check). */
  canCoachReview: boolean;
  /** Is one of this athlete's guardians (people service). */
  isGuardian: boolean;
  /** Is this athlete, signed in for themselves. */
  isAthlete: boolean;
}

/** The portrait as the review sees it. */
export interface PortraitUnderReview {
  status: PortraitReviewStatus;
  /** The athlete is 18 or over on the day: they decide for themselves. */
  athleteAdult: boolean;
  /** The AI portrait consent stands now (`aiPortraitGranted`). */
  aiPortrait: boolean;
  /** The view carries the AI-made mark (`isPortraitMarked`). */
  marked: boolean;
  /** Borderline check words from MD-4 (e.g. `likeness_borderline`) the coach must acknowledge. */
  flags: readonly string[];
}

export interface PortraitReviewInput {
  action: PortraitReviewAction;
  /** Required for `coach_return`; ignored otherwise. */
  reason?: string | null;
  /** The borderline flags the coach looked at; every flag must be here to pass. */
  acknowledged?: readonly string[] | null;
}

export type PortraitReviewRefusal =
  | "mediaday_portrait_not_found"
  | "mediaday_review_not_allowed"
  | "mediaday_review_wrong_status"
  | "mediaday_consent_missing"
  | "mediaday_portrait_unmarked"
  | "mediaday_review_flags_unacknowledged"
  | "mediaday_review_reason_required";

export type PortraitReviewDecision =
  | {
      ok: true;
      from: PortraitReviewStatus;
      to: PortraitReviewStatus;
      step: PortraitReviewStep;
      reason: PortraitReturnReason | null;
      /** The image and the provider's copy go once this move is stored. */
      drops: boolean;
    }
  | { ok: false; code: PortraitReviewRefusal };

/** The caller may decide for the family: the child's guardian, or the adult athlete themself. */
export function decidesForFamily(
  p: Pick<PortraitUnderReview, "athleteAdult">,
  r: Pick<PortraitReviewer, "isGuardian" | "isAthlete">,
): boolean {
  return p.athleteAdult ? r.isAthlete : r.isGuardian;
}

/**
 * Can this caller see the portrait at all? Staff reviewers see every status; the family sees it
 * only once the coach has passed it. Anyone else: no (the service answers `not_found`).
 */
export function portraitVisibleTo(
  p: Pick<PortraitUnderReview, "status" | "athleteAdult">,
  r: PortraitReviewer,
): boolean {
  if (r.canCoachReview) return true;
  return decidesForFamily(p, r) && FAMILY_VISIBLE.has(p.status);
}

/**
 * May the service sign the image for this caller (`resultUrl`)? Visible to them, not sent back or
 * declined, carrying the AI-made mark, and the AI portrait consent standing now.
 */
export function portraitImageSignableFor(p: PortraitUnderReview, r: PortraitReviewer): boolean {
  return portraitVisibleTo(p, r) && !DROPPED.has(p.status) && p.marked && p.aiPortrait;
}

/** Does reaching this status drop the image and the provider's copy? */
export function portraitReviewDrops(status: PortraitReviewStatus): boolean {
  return DROPPED.has(status);
}

/** The one rule every review endpoint runs. Refusals are closed codes, checked in this order. */
export function decidePortraitReview(
  p: PortraitUnderReview,
  r: PortraitReviewer,
  input: PortraitReviewInput,
): PortraitReviewDecision {
  if (!portraitVisibleTo(p, r)) return { ok: false, code: "mediaday_portrait_not_found" };
  const move = MOVES[input.action];
  if (!move) return { ok: false, code: "mediaday_review_not_allowed" };
  const coachStep = input.action === "coach_approve" || input.action === "coach_return";
  const allowed = coachStep ? r.canCoachReview : decidesForFamily(p, r);
  if (!allowed) return { ok: false, code: "mediaday_review_not_allowed" };
  if (!move.from.includes(p.status)) return { ok: false, code: "mediaday_review_wrong_status" };

  const approving = input.action === "coach_approve" || input.action === "family_approve";
  if (approving) {
    if (!p.marked) return { ok: false, code: "mediaday_portrait_unmarked" };
    if (!p.aiPortrait) return { ok: false, code: "mediaday_consent_missing" };
  }
  if (input.action === "coach_approve") {
    const seen = new Set(input.acknowledged ?? []);
    if (p.flags.some((f) => !seen.has(f))) {
      return { ok: false, code: "mediaday_review_flags_unacknowledged" };
    }
  }
  let reason: PortraitReturnReason | null = null;
  if (input.action === "coach_return") {
    if (!isPortraitReturnReason(input.reason)) {
      return { ok: false, code: "mediaday_review_reason_required" };
    }
    reason = input.reason;
  }
  return {
    ok: true,
    from: p.status,
    to: move.to,
    step: PORTRAIT_REVIEW_STEP[input.action],
    reason,
    drops: portraitReviewDrops(move.to),
  };
}

/**
 * The actions the server offers this caller on this portrait (the buttons a surface shows). An
 * approval is offered only while it would be accepted; sending back and declining whenever the
 * status allows them.
 */
export function portraitReviewActionsFor(
  p: PortraitUnderReview,
  r: PortraitReviewer,
): PortraitReviewAction[] {
  return PORTRAIT_REVIEW_ACTIONS.filter((action) => {
    const d = decidePortraitReview(p, r, {
      action,
      reason: action === "coach_return" ? "other" : null,
      acknowledged: p.flags,
    });
    return d.ok;
  });
}

/** Where an approved portrait may be used. */
export interface PortraitUse {
  /** Inside the academy: the athlete's profile, card and family app. */
  academy: boolean;
  /** Outside it: the website, social channels, print. */
  public: boolean;
}

/**
 * Where a portrait may be used: inside the academy only once approved with the AI portrait consent
 * standing; publicly only when, on top of that, a current Marketing consent stands.
 */
export function portraitUseFor(
  status: PortraitReviewStatus,
  consent: { aiPortrait: boolean; marketing: boolean },
): PortraitUse {
  const academy = status === "approved" && consent.aiPortrait;
  return { academy, public: academy && consent.marketing };
}

/** Who is told about a move: the family when it waits for them, the requester otherwise. */
export function portraitReviewNotice(
  to: PortraitReviewStatus,
): { to: "family" | "requester"; key: string } | null {
  switch (to) {
    case "awaiting_family":
      return { to: "family", key: "mediaday.review.notice.awaitingFamily" };
    case "coach_returned":
      return { to: "requester", key: "mediaday.review.notice.returned" };
    case "approved":
      return { to: "requester", key: "mediaday.review.notice.approved" };
    case "declined":
      return { to: "requester", key: "mediaday.review.notice.declined" };
    default:
      return null;
  }
}

/** The audit line for a stored review move: ids, status words, a reason code and a count only. */
export function portraitReviewAudit(
  job: { id: string; athleteId: string },
  d: Extract<PortraitReviewDecision, { ok: true }>,
  acknowledgedFlags = 0,
) {
  const changes: {
    field: string;
    before?: string | number;
    after: string | number;
    class: "internal";
  }[] = [{ field: "reviewStatus", before: d.from, after: d.to, class: "internal" }];
  if (d.reason) changes.push({ field: "returnReason", after: d.reason, class: "internal" });
  if (d.step === "coach_approved") {
    changes.push({ field: "flagsAcknowledged", after: acknowledgedFlags, class: "internal" });
  }
  return {
    action: `portrait.${d.step}` as const,
    scopePath: "root",
    target: { type: "portrait" as const, id: job.id, athleteId: job.athleteId },
    changes,
    dedupeKey: `portrait.${d.step}:${job.id}:${d.from}`,
  };
}
