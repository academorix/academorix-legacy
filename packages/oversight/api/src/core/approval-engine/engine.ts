/*
 * THE APPROVALS STATE MACHINE (spec section 9.3), as pure functions. A governed write is held as an
 * approval with steps; the steps are decided one at a time by different officials, an approval waits
 * seven days and then expires, and when the last step approves the original action is applied **once**.
 * Nothing here stores, applies or reads a clock: the fixture (`src/core/fixture/approvals.ts`) keeps the
 * approvals and applies the governed actions, and `services/oversight` will do the same over its
 * own store (ADR 0010: a pure rule both sides need lives in a package). Dependency-free: no import
 * at all, so the module is its own entry (`@academorix/oversight-api/approvals`).
 *
 * The rules, in one place:
 *  - the official who asks fills the chain's first step and decides none of the approvals;
 *  - the approvals are the chain's steps after the first, cut to `differentPeople - 1` of them;
 *  - no official decides two steps of one approval, and none decides their own request;
 *  - an approval waits `EXPIRES_AFTER_DAYS` days; after that it is `expired` and applies nothing;
 *  - the action is applied once: only an `approved` approval with no application yet is applied.
 */

export const EXPIRES_AFTER_DAYS = 7;
export const DAY_MS = 86_400_000;

export type EngineApprovalState = "pending" | "approved" | "declined" | "withdrawn" | "expired";
export type EngineStepState = "waiting" | "approved" | "declined";

/** An official, as the rules need them: the stable id and the key the decision is recorded under. */
export interface EngineActor {
  id: string;
  key: string;
}

export interface EngineStep {
  state: EngineStepState;
  /** An official the requester named for this step: only they decide it. */
  approverId?: string;
  /** Who decided it (the actor's `key`). */
  by?: string;
}

/** What the rules read of an approval: a stored approval has these fields and more. */
export interface EngineApproval {
  /** The requester's id. */
  byId: string;
  state: EngineApprovalState;
  /** The clock instant the approval stops waiting. */
  expiresAtMs: number;
  steps: readonly EngineStep[];
  application?: { state: "applied" | "not_applied" };
}

/** The steps that decide: the chain's last `differentPeople - 1` (the first step proposes). */
export function approversOf<Role>(steps: readonly Role[], differentPeople: number): Role[] {
  return differentPeople > 1 ? steps.slice(Math.max(1, steps.length - (differentPeople - 1))) : [];
}

/** The steps of a new approval: every approver role waiting, the first named by the requester when they did. */
export function buildSteps<Role>(
  approvers: readonly Role[],
  namedApproverId?: string,
): { role: Role; approverId?: string; state: "waiting" }[] {
  return approvers.map((role, i) => ({
    role,
    ...(i === 0 && namedApproverId ? { approverId: namedApproverId } : {}),
    state: "waiting" as const,
  }));
}

/** When an approval asked at `nowMs` stops waiting. */
export const expiresAtMsOf = (nowMs: number, days: number = EXPIRES_AFTER_DAYS): number =>
  nowMs + days * DAY_MS;

/** The state now: a pending approval whose time ran out is `expired`, whatever was stored. */
export const effectiveState = (a: EngineApproval, nowMs: number): EngineApprovalState =>
  a.state === "pending" && nowMs >= a.expiresAtMs ? "expired" : a.state;

/** The step that waits now, or -1. */
export const currentIndex = (a: Pick<EngineApproval, "steps">): number =>
  a.steps.findIndex((s) => s.state === "waiting");

/** Why an official may not decide the approval at all (before their role or reach), or `null`. */
export type DecisionRefusal = "approval_expired" | "approval_closed" | "same_approver";

export function decisionRefusal(
  a: EngineApproval,
  actor: EngineActor,
  nowMs: number,
): DecisionRefusal | null {
  const state = effectiveState(a, nowMs);
  if (state === "expired") return "approval_expired";
  if (state !== "pending") return "approval_closed";
  // Four eyes: not the official who asked, and never two steps by one official.
  if (actor.id === a.byId || a.steps.some((s) => s.by === actor.key)) return "same_approver";
  return null;
}

/**
 * Whether the official may decide the step that waits now. `fills` says whether they can fill the
 * step's role (the fixture's rule over roles, extra roles and committees) and `reaches` whether the
 * record the approval is about is in their section and reach. A step the requester named is only
 * that official's.
 */
export function mayDecide(
  a: EngineApproval,
  actor: EngineActor,
  nowMs: number,
  can: { fills: (stepIndex: number) => boolean; reaches: boolean },
): boolean {
  if (decisionRefusal(a, actor, nowMs) !== null) return false;
  const index = currentIndex(a);
  const step = a.steps[index];
  if (!step) return false;
  if (step.approverId ? step.approverId !== actor.id : !can.fills(index)) return false;
  return can.reaches;
}

/** What a decision does to the approval. `apply` is true on the one decision that applies the action. */
export interface Transition {
  step: "approved" | "declined";
  approval: "pending" | "approved" | "declined";
  /** The last step approved: apply the original action now, once. */
  apply: boolean;
}

/** The result of a decision on the step that waits now (nothing is changed: the caller stores it). */
export function transition(a: EngineApproval, decision: "approve" | "decline"): Transition {
  if (decision === "decline") return { step: "declined", approval: "declined", apply: false };
  const index = currentIndex(a);
  const othersWaiting = a.steps.some((s, i) => i !== index && s.state === "waiting");
  return othersWaiting
    ? { step: "approved", approval: "pending", apply: false }
    : { step: "approved", approval: "approved", apply: true };
}

/** An action is applied once: only an approved approval with no application on record. */
export const mayApply = (a: Pick<EngineApproval, "state" | "application">): boolean =>
  a.state === "approved" && a.application === undefined;

/** Why the requester may not withdraw (not theirs, or no longer waiting), or `null`. */
export type WithdrawRefusal = "not_requester" | "approval_expired" | "approval_closed";

export function withdrawRefusal(
  a: EngineApproval,
  actor: EngineActor,
  nowMs: number,
): WithdrawRefusal | null {
  if (a.byId !== actor.id) return "not_requester";
  const state = effectiveState(a, nowMs);
  if (state === "expired") return "approval_expired";
  return state === "pending" ? null : "approval_closed";
}
