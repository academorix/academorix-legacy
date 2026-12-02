/*
 * THE APPROVALS ENGINE, pure (ACA-1539, OV-P6; contract `ApprovalsEngineApi`, spec 9; HIGH). A governed
 * write does not apply when it is asked for: it is held as an approval with the steps of the chain that
 * governs it, decided one at a time by different officials, and when the last step approves the original
 * action is applied once. This file holds the rules, the chains and the shapes; the store is
 * approvals-store.ts, the engine that holds and applies is approvals-engine.ts and the wire is
 * approvals-api.ts.
 *
 * The state machine (`approversOf` .. `withdrawRefusal`) is the contract package's own
 * (`@academorix/oversight-api/approvals`, `src/core/approval-engine/engine.ts`), copied here because
 * services do not import that package (the same way figures.ts keeps the package's reach rule);
 * `approvals.test.ts` runs both over the same cases, so a drift fails there. Dependency free.
 *
 * The rules, in one place:
 *  - the official who asks fills the chain's first step and decides none of the approvals;
 *  - the approvals are the chain's steps after the first, cut to `differentPeople - 1` of them;
 *  - no official decides two steps of one approval, and none decides their own request;
 *  - an approval waits seven days; after that it is `expired` and applies nothing;
 *  - the action is applied once: only an `approved` approval with no application yet is applied;
 *  - one approval waits on a record at a time (`approval_pending`).
 */

import type { OFFICIAL_ROLES } from "../../audit/functions/audit";

export const EXPIRES_AFTER_DAYS = 7;
export const DAY_MS = 86_400_000;

/** The shortest and the longest words an approver or a requester writes (spec 9.3). */
export const REASON_MIN = 20;
export const REASON_MAX = 500;

export type ApprovalState = "pending" | "approved" | "declined" | "withdrawn" | "expired";
export type StepState = "waiting" | "approved" | "declined";

export const APPROVAL_STATES: readonly ApprovalState[] = [
  "pending",
  "approved",
  "declined",
  "withdrawn",
  "expired",
];

export type OfficialRoleWord = (typeof OFFICIAL_ROLES)[number];

/** Who fills a step of a chain: a role, the appeals committee, or a second approver. */
export type ChainStep =
  | OfficialRoleWord
  | "reviewer"
  | "approver"
  | "appeals_committee"
  | "second_approver";

export type ChainAction =
  | "warning"
  | "fine_small"
  | "fine_large"
  | "measure"
  | "suspension"
  | "pack_publish";

export type ApprovalActionKind =
  | "issue_case_step"
  | "close_case"
  | "approve_request"
  | "change_standard"
  | "publish_pack";

/** What a chain can be bound to (the contract's `GovernedAction`). */
export type GovernedAction =
  | "notice"
  | "warning"
  | "fine"
  | "measure"
  | "suspension"
  | "close_case"
  | "approve_request"
  | "change_standard"
  | "publish_pack";

export type CaseLadderStep = "notice" | "warning" | "fine_reference" | "measure";

/** The four writes a domain hands over to be governed (the contract's governed routes). */
export type GovernedMethod =
  | "issueCaseStep"
  | "approveRequest"
  | "saveStandardChange"
  | "requestPackPublication";

export type SubjectKind = "case" | "request" | "standard" | "pack";

export const SUBJECT_KINDS: readonly SubjectKind[] = ["case", "request", "standard", "pack"];

export interface ApprovalAction {
  kind: ApprovalActionKind;
  /** For `issue_case_step`: the ladder step. */
  step?: CaseLadderStep;
  governs: GovernedAction;
}

export interface Chain {
  action: ChainAction;
  steps: readonly ChainStep[];
  /** How many different people the chain needs: the same person never fills two steps. */
  differentPeople: number;
}

/**
 * The authority's built-in chains until its own are stored (`addApprovalChain` and the profile's
 * `secondApproverFor` arrive with the authority profile, OV-P3): the strict reading everywhere. A warning
 * is approved by a second person (the contract's `secondApproverFor` is the authority's law, which the
 * service does not hold yet), a fine by the chairman and a second approver, a measure by the chairman, a
 * suspension by the appeals committee and the chairman, a standards pack by the head of licensing and the
 * chairman. The small fine chain needs the authority's fine threshold (its profile): until it is known
 * every fine takes the large chain, never the lighter one.
 */
export const BUILT_IN_CHAINS: readonly Chain[] = [
  { action: "warning", steps: ["inspector", "head_of_licensing"], differentPeople: 2 },
  {
    action: "fine_large",
    steps: ["head_of_licensing", "reviewer", "chairman", "second_approver"],
    differentPeople: 3,
  },
  { action: "measure", steps: ["head_of_licensing", "chairman"], differentPeople: 2 },
  {
    action: "suspension",
    steps: ["head_of_licensing", "appeals_committee", "chairman"],
    differentPeople: 3,
  },
  {
    action: "pack_publish",
    steps: ["analyst", "head_of_licensing", "chairman"],
    differentPeople: 3,
  },
];

/** How a built-in chain maps onto the action it governs. */
const BUILT_IN: Readonly<
  Record<ChainAction, { kind: ApprovalActionKind; step?: CaseLadderStep; governs: GovernedAction }>
> = {
  warning: { kind: "issue_case_step", step: "warning", governs: "warning" },
  fine_small: { kind: "issue_case_step", step: "fine_reference", governs: "fine" },
  fine_large: { kind: "issue_case_step", step: "fine_reference", governs: "fine" },
  measure: { kind: "issue_case_step", step: "measure", governs: "measure" },
  suspension: { kind: "issue_case_step", step: "measure", governs: "suspension" },
  pack_publish: { kind: "publish_pack", governs: "publish_pack" },
};

export interface ApprovalRule {
  id: string;
  action: ApprovalAction;
  source: { kind: "built_in"; chain: ChainAction };
  /** Whoever fills this step proposes the action; they decide none of the approvals. */
  proposer: ChainStep;
  /** The steps that decide, in order. Never the proposer, never the same person twice. */
  approvers: readonly ChainStep[];
  differentPeople: number;
  /** An action of this rule is held for approval now. */
  governed: boolean;
}

/** The steps that decide: the chain's last `differentPeople - 1` (the first step proposes). */
export function approversOf<Role>(steps: readonly Role[], differentPeople: number): Role[] {
  return differentPeople > 1 ? steps.slice(Math.max(1, steps.length - (differentPeople - 1))) : [];
}

/** The steps of a new approval: every approver role waiting. */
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

/** The rules in force: one per governed action. `governed` is whether governing is on for the authority. */
export function rulesOf(governed: boolean): ApprovalRule[] {
  const rules: ApprovalRule[] = [];
  for (const chain of BUILT_IN_CHAINS) {
    const map = BUILT_IN[chain.action];
    const approvers = approversOf(chain.steps, chain.differentPeople);
    if (approvers.length === 0) continue;
    rules.push({
      id: `rule_${chain.action}`,
      action: {
        kind: map.kind,
        ...(map.step ? { step: map.step } : {}),
        governs: map.governs,
      },
      source: { kind: "built_in", chain: chain.action },
      proposer: chain.steps[0]!,
      approvers,
      differentPeople: chain.differentPeople,
      governed,
    });
  }
  return rules;
}

/** The rule that governs an action now, or `null`: nothing holds it and it applies at once. */
export function ruleFor(governed: boolean, governs: GovernedAction): ApprovalRule | null {
  if (!governed) return null;
  return rulesOf(true).find((r) => r.action.governs === governs) ?? null;
}

/** The action a domain's `governs` word stands for (the contract's `CUSTOM_ACTION`). */
export const ACTION_OF: Readonly<Record<GovernedAction, Omit<ApprovalAction, "governs">>> = {
  notice: { kind: "issue_case_step", step: "notice" },
  warning: { kind: "issue_case_step", step: "warning" },
  fine: { kind: "issue_case_step", step: "fine_reference" },
  measure: { kind: "issue_case_step", step: "measure" },
  suspension: { kind: "issue_case_step", step: "measure" },
  close_case: { kind: "close_case" },
  approve_request: { kind: "approve_request" },
  change_standard: { kind: "change_standard" },
  publish_pack: { kind: "publish_pack" },
};

/* ------------------------------------------------------------------------------ roles */

/**
 * The roles that carry the contract's `approvals` section (`ROLE_CAPABILITIES`): the chairman, the head
 * of licensing, the inspector and the analyst. The auditor reads only inside a granted window, whose
 * store is not built (ADR 0065 point 3), so the auditor is refused for now, as in the audit log.
 */
export const APPROVAL_ROLES: readonly OfficialRoleWord[] = [
  "chairman",
  "head_of_licensing",
  "inspector",
  "analyst",
];

/** `can.viewAccess` (the approval chains and every approval): the chairman and the head of licensing. */
export const VIEW_ACCESS_ROLES: readonly OfficialRoleWord[] = ["chairman", "head_of_licensing"];

export const canViewAccess = (role: string): boolean =>
  (VIEW_ACCESS_ROLES as readonly string[]).includes(role);

/** The section of the contract that holds the record an approval is about. */
const SECTION_ROLES: Readonly<Record<SubjectKind, readonly OfficialRoleWord[]>> = {
  case: ["chairman", "head_of_licensing", "inspector"],
  request: ["chairman", "head_of_licensing"],
  standard: ["chairman", "head_of_licensing", "analyst"],
  pack: ["chairman", "head_of_licensing", "analyst"],
};

/** Whether the role has the section the approval's record lives in (`cases`, `requests`, `standards`). */
export const hasSectionFor = (role: string, kind: SubjectKind): boolean =>
  (SECTION_ROLES[kind] as readonly string[]).includes(role);

/**
 * Whether an official can fill a step. A role fills its own step; a second approver is whoever
 * approves measures (the chairman, the head of licensing); the appeals committee is whoever sits on
 * appeals (the inspector, the safeguarding lead, the analyst). `reviewer` and `approver` are extra roles
 * the principal does not carry (the members' store is identity's), so no official fills them yet: a chain
 * never counts on one (the built-in chains name them only in their proposing half).
 */
export function fillsStep(role: string, step: ChainStep): boolean {
  if (step === "appeals_committee")
    return role === "inspector" || role === "safeguarding_lead" || role === "analyst";
  if (step === "second_approver") return role === "chairman" || role === "head_of_licensing";
  if (step === "reviewer" || step === "approver") return false;
  return role === step;
}

/* ------------------------------------------------------------------- the state machine */

export interface EngineActor {
  id: string;
  /** The key a decision is recorded under (the official's user id). */
  key: string;
}

export interface EngineStep {
  state: StepState;
  /** An official the requester named for this step: only they decide it. */
  approverId?: string;
  /** Who decided it (the actor's `key`). */
  by?: string;
}

export interface EngineApproval {
  /** The requester's id. */
  byId: string;
  state: ApprovalState;
  /** The clock instant the approval stops waiting. */
  expiresAtMs: number;
  steps: readonly EngineStep[];
  application?: { state: "applied" | "not_applied" };
}

/** When an approval asked at `nowMs` stops waiting. */
export const expiresAtMsOf = (nowMs: number, days: number = EXPIRES_AFTER_DAYS): number =>
  nowMs + days * DAY_MS;

/** The state now: a pending approval whose time ran out is `expired`, whatever was stored. */
export const effectiveState = (a: EngineApproval, nowMs: number): ApprovalState =>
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
 * step's role and `reaches` whether the record the approval is about is in their section and reach. A
 * step the requester named is only that official's.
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

/* --------------------------------------------------------------------------- words */

/**
 * The words an approver or a requester writes (spec 9.3): trimmed; a decline needs 20 to 500 characters,
 * an approval or a withdrawal up to 500. The screen for a person is text-guard.ts. Returns the problem's
 * field message, or null.
 */
export function reasonProblem(
  text: string,
  mode: "decline" | "approve" | "withdraw" | "note",
): string | null {
  if (text.length > REASON_MAX) return `up to ${REASON_MAX} characters`;
  if (mode === "decline" && text.length < REASON_MIN)
    return `${REASON_MIN} to ${REASON_MAX} characters`;
  return null;
}

/* --------------------------------------------------------------------------- cursor */

/** An opaque cursor over the newest-first order: the sequence number the next page starts below. */
export const encodeApprovalCursor = (seq: number): string =>
  Buffer.from(`apr:${seq}`, "utf8").toString("base64url");

/** The sequence number a cursor stands for, or null when it is not ours. */
export function decodeApprovalCursor(cursor: string): number | null {
  if (cursor.length > 64 || !/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const m = /^apr:(\d{1,15})$/.exec(Buffer.from(cursor, "base64url").toString("utf8"));
  if (!m) return null;
  const seq = Number(m[1]);
  return Number.isSafeInteger(seq) && seq >= 1 ? seq : null;
}

/** 1 to 100, 25 by default; anything else is refused by the endpoint. */
export function approvalPageSize(limit: number | undefined): number | null {
  if (limit === undefined) return 25;
  return Number.isInteger(limit) && limit >= 1 && limit <= 100 ? limit : null;
}
