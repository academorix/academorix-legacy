import type { ApprovalStep, ChainStep, PendingAction } from "@academorix/oversight-api";
import { holdsAPerson } from "@academorix/oversight-api/privacy";

/*
 * The official's approvals on the phone (M3, ACA-1331), with no React (the node test runs it): how
 * long an approval still waits, the step that decides now, what a decision did, which refusal is
 * which, and the check of a reason before it is sent. The server decides every rule (who may
 * decide, in which order, how long it waits, `can.decide`); this only says it in the catalogue's
 * words. The same reading as the web app (`apps/oversight/oversight/src/functions/approvals.function.ts`).
 */

/** A reason: 20 to 500 characters to decline, up to 500 to approve. Never a person's name. */
export const REASON_MIN = 20;
export const REASON_MAX = 500;

export type Decision = "approve" | "decline";

export const decisionFrom = (value: unknown): Decision | null =>
  value === "approve" || value === "decline" ? value : null;

const DAY_MS = 86_400_000;

/**
 * Whole days an undecided approval still waits, counted up (a part of a day is a day), never below
 * zero. `null` once it is no longer pending. The clock is the server's (`serverNow`, `session.now`).
 */
export function daysLeft(
  approval: Pick<PendingAction, "state" | "expiresAt">,
  now: string,
): number | null {
  if (approval.state !== "pending") return null;
  const left = Date.parse(approval.expiresAt) - Date.parse(now);
  return Number.isFinite(left) ? Math.max(0, Math.ceil(left / DAY_MS)) : null;
}

/** Whether an approval runs out on the server's day (`today` is `YYYY-MM-DD`) or has already. */
export const expiresToday = (approval: Pick<PendingAction, "state" | "expiresAt">, today: string) =>
  approval.state === "pending" && approval.expiresAt.slice(0, 10) <= today;

/** The step that waits for a decision now, if the approval is still pending. */
export function nextStep(
  approval: Pick<PendingAction, "state" | "steps">,
): ApprovalStep | undefined {
  return approval.state === "pending" ? approval.steps.find((s) => s.current) : undefined;
}

/** What a step is to the reader. */
export type StepStatus = "approved" | "declined" | "next" | "later" | "not_reached";

export function stepStatus(approval: Pick<PendingAction, "state">, step: ApprovalStep): StepStatus {
  if (step.state === "approved") return "approved";
  if (step.state === "declined") return "declined";
  if (approval.state !== "pending") return "not_reached";
  return step.current ? "next" : "later";
}

/**
 * What a decision did, from the approval as the server answered it:
 *   next         approved, and another step decides now
 *   applied      the last step approved and the action was applied
 *   not_applied  the last step approved but the record had moved on: nothing was applied
 *   declined     declined: nothing was applied
 *   closed       the answer shows it ended some other way (a replay of an older decision)
 */
export type DecisionOutcome = "next" | "applied" | "not_applied" | "declined" | "closed";

export function decisionOutcome(
  approval: Pick<PendingAction, "state" | "application">,
): DecisionOutcome {
  if (approval.state === "declined") return "declined";
  if (approval.state === "approved")
    return approval.application?.state === "applied"
      ? "applied"
      : approval.application?.state === "not_applied"
        ? "not_applied"
        : "closed";
  return approval.state === "pending" ? "next" : "closed";
}

/** The catalogue key of what a decision did (`oversight.approvals.decide.done.*`). */
export const OUTCOME_KEY = {
  next: "oversight.approvals.decide.done.next",
  applied: "oversight.approvals.decide.done.applied",
  not_applied: "oversight.approvals.decide.done.notApplied",
  declined: "oversight.approvals.decide.done.declined",
  closed: "oversight.approvals.refused.approval_closed",
} as const satisfies Record<DecisionOutcome, string>;

/**
 * Which refusal a decision got (`oversight.approvals.refused.<key>`), read by the error's shape:
 *   same_approver     the official who asked, or who already decided another step
 *   not_your_step     the step is not theirs (their role, reach or the named official)
 *   approval_closed   already approved, declined or withdrawn
 *   approval_expired  its time ran out
 *   stale_revision    someone decided since this view was made: read it again
 *   reason            the reason is too short to decline, too long, or holds a person
 *   other             anything else (a step-up is the step-up sheet's, never a refusal here)
 */
export type ApprovalRefusal =
  | "same_approver"
  | "not_your_step"
  | "approval_closed"
  | "approval_expired"
  | "stale_revision"
  | "reason"
  | "other";

const NAMED: readonly ApprovalRefusal[] = [
  "same_approver",
  "not_your_step",
  "approval_closed",
  "approval_expired",
];

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
}

export function approvalRefusalOf(error: unknown): ApprovalRefusal {
  if (typeof error !== "object" || error === null) return "other";
  const e = error as ErrorLike;
  if (e.code === "aborted") return "stale_revision";
  if (e.code === "invalid_argument") {
    const fields = Array.isArray(e.details)
      ? (e.details as { field?: unknown }[]).map((d) => d?.field)
      : [];
    return fields.includes("reason") ? "reason" : "other";
  }
  return NAMED.find((r) => r === e.reason) ?? "other";
}

/** Whether the approval reached its end, so the screen reads it again rather than retrying. */
export const isEndedRefusal = (refusal: ApprovalRefusal): boolean =>
  refusal === "approval_closed" || refusal === "approval_expired" || refusal === "stale_revision";

export type ReasonProblem = "reason_needed" | "too_long" | "names_person";

/**
 * The phone's check of a reason before it is sent (the server checks again): a decline needs 20 to
 * 500 characters, an approval up to 500, and neither may hold a person.
 */
export function reasonProblem(decision: Decision, reason: string): ReasonProblem | null {
  const text = reason.trim();
  if (decision === "decline" && text.length < REASON_MIN) return "reason_needed";
  if (text.length > REASON_MAX) return "too_long";
  if (text && holdsAPerson(text)) return "names_person";
  return null;
}

/** The catalogue key of a step's role (who fills it when no official is named). */
export function roleKey(step: ChainStep): string {
  if (step === "appeals_committee" || step === "second_approver")
    return `oversight.access.step.${step}`;
  if (step === "reviewer" || step === "approver") return `oversight.access.role.${step}`;
  return `oversight.role.${step}`;
}
