import type {
  ListVisitReviewsQuery,
  ReviewFlag,
  VisitReview,
  VisitReviewDecision,
  VisitReviewState,
} from "@academorix/oversight-api";
import { reviewDecisionNeedsReason } from "@academorix/oversight-api/checklist";

/*
 * The review queue of closed visits as pure rules (no React: the node test runs this file as it is). A closed visit is
 * flagged by what the app saw (a start off site, answers too fast, evidence missing, a tamper signal, a long absence)
 * or picked at random from the clean ones, and an official who may review visits decides it: accepted, needs a
 * follow-up, or escalated. A decision other than "accepted" says why, in 10 to 500 characters that never name a
 * person. Whether a row may still be decided is the row's own state.
 */

export const REVIEW_STATES: readonly VisitReviewState[] = ["waiting", "decided"];
export const REVIEW_FLAGS: readonly ReviewFlag[] = [
  "off_site_start",
  "fast_answers",
  "evidence_missing",
  "tamper_signal",
  "long_out_of_app",
  "random_sample",
];
export const REVIEW_DECISIONS: readonly VisitReviewDecision[] = [
  "accepted",
  "needs_follow_up",
  "escalated",
];
export const REASON_MIN = 10;
export const REASON_MAX = 500;

export interface ReviewView {
  state: VisitReviewState;
  flag: ReviewFlag | null;
}

/** What the address asks for; a word that is not a state or a flag falls back (waiting, every flag). */
export function reviewViewOf(params: { state: string | null; flag: string | null }): ReviewView {
  return {
    state: REVIEW_STATES.find((s) => s === params.state) ?? "waiting",
    flag: REVIEW_FLAGS.find((f) => f === params.flag) ?? null,
  };
}

/** The query for the list: the state and the flag; the server owns the order (flagged first) and the page. */
export function reviewQuery(view: ReviewView): Omit<ListVisitReviewsQuery, "cursor"> {
  return { state: view.state, ...(view.flag ? { flag: view.flag } : {}) };
}

/** Only a visit still waiting may be decided. */
export const canDecide = (review: Pick<VisitReview, "state">): boolean =>
  review.state === "waiting";

export type ReasonProblem = "short" | "long" | "person";

/**
 * What is wrong with the reason. "Accepted" needs none unless the visit carries a tamper or off-site flag (a reason that
 * is given must still name no one); the other two need 10 to 500 characters (the contract's rule, `reviewDecisionNeedsReason`). `holdsAPerson` is the shared helper.
 */
export function reasonProblem(
  decision: VisitReviewDecision,
  reason: string,
  holdsAPerson: (text: string) => boolean,
  flags: readonly ReviewFlag[] = [],
): ReasonProblem | null {
  const text = reason.trim();
  const needed = reviewDecisionNeedsReason(decision, flags);
  if (!needed && text === "") return null;
  if (needed && text.length < REASON_MIN) return "short";
  if (text.length > REASON_MAX) return "long";
  return holdsAPerson(text) ? "person" : null;
}

/** What the decision sends: the reason only when there is one to send. */
export function decisionFields(
  decision: VisitReviewDecision,
  reason: string,
): { decision: VisitReviewDecision; reason?: string } {
  const text = reason.trim();
  return text ? { decision, reason: text } : { decision };
}
