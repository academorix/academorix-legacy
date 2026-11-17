import type {
  ApprovalScope,
  ApprovalState,
  ApprovalStep,
  GovernedAction,
  PendingAction,
} from "@academorix/oversight-api";

/*
 * The rules of the approvals screens, with no React (the node test runs this file as it is): what a
 * step of a chain is to the person reading it, how long an approval still waits, what the inbox asks
 * the server for, how a held write is told from an applied one, and which refusal of a decision or a
 * withdrawal is which. The server decides every rule (who may decide, in which order, how long it
 * waits); this only says it in the catalogue's words.
 */

/* ------------------------------------------------------------------------------ the inbox */

export const SCOPES: readonly ApprovalScope[] = ["mine", "requested", "all"];

/** The scopes this official is offered: `all` is the server's answer for `viewAccess`. */
export function scopesFor(can: { viewAccess: boolean }): readonly ApprovalScope[] {
  return can.viewAccess ? SCOPES : SCOPES.filter((s) => s !== "all");
}

/** The state tabs under a scope. `null` is every state. What waits for me is pending by definition. */
export const STATE_TABS: readonly (ApprovalState | null)[] = [
  null,
  "pending",
  "approved",
  "declined",
  "withdrawn",
  "expired",
];

/** The state tabs a scope shows: "mine" has only what waits for the caller, so it has none. */
export const stateTabsFor = (scope: ApprovalScope): readonly (ApprovalState | null)[] =>
  scope === "mine" ? [] : STATE_TABS;

/** The scope and state named in the address, or the defaults (what waits for me, every state). */
export function inboxViewOf(
  params: { scope: string | null; state: string | null },
  offered: readonly ApprovalScope[],
): { scope: ApprovalScope; state: ApprovalState | null } {
  const scope = offered.find((s) => s === params.scope) ?? "mine";
  const tabs = stateTabsFor(scope);
  const state = tabs.find((s) => s !== null && s === params.state) ?? null;
  return { scope, state };
}

/** The `listApprovals` query of a view (no `state` for every state). */
export function inboxQuery(view: { scope: ApprovalScope; state: ApprovalState | null }): {
  scope: ApprovalScope;
  state?: ApprovalState;
} {
  return view.state === null ? { scope: view.scope } : { scope: view.scope, state: view.state };
}

/** The server's count for a scope's tab, `undefined` before the first answer. */
export function scopeCount(
  counts: { mine: number; requested: number; pending: number } | undefined,
  scope: ApprovalScope,
): number | undefined {
  if (!counts) return undefined;
  return scope === "mine" ? counts.mine : scope === "requested" ? counts.requested : counts.pending;
}

/* -------------------------------------------------------------------------------- steps */

/**
 * What a step is to the reader:
 *   approved, declined   decided: by whom and when are the step's own
 *   next                 the step that waits for a decision now
 *   later                waits for the step before it
 *   not_reached          the approval ended (declined, withdrawn, expired) before it came to this step
 */
export type StepStatus = "approved" | "declined" | "next" | "later" | "not_reached";

export function stepStatus(approval: Pick<PendingAction, "state">, step: ApprovalStep): StepStatus {
  if (step.state === "approved") return "approved";
  if (step.state === "declined") return "declined";
  if (approval.state !== "pending") return "not_reached";
  return step.current ? "next" : "later";
}

/** The step that waits for a decision now, if the approval is still pending. */
export function nextStep(
  approval: Pick<PendingAction, "state" | "steps">,
): ApprovalStep | undefined {
  return approval.state === "pending" ? approval.steps.find((s) => s.current) : undefined;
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
  approval: Pick<PendingAction, "state" | "steps" | "application">,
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

/* ------------------------------------------------------------------------------- waiting */

const DAY_MS = 86_400_000;

/**
 * Whole days an undecided approval still waits, counted up (a part of a day is a day), never below
 * zero. `null` once it is no longer pending. The clock is the server's (`session.now`).
 */
export function daysLeft(
  approval: Pick<PendingAction, "state" | "expiresAt">,
  now: string,
): number | null {
  if (approval.state !== "pending") return null;
  const left = Date.parse(approval.expiresAt) - Date.parse(now);
  return Number.isFinite(left) ? Math.max(0, Math.ceil(left / DAY_MS)) : null;
}

/* --------------------------------------------------------------------- a held write's answer */

/** The answer of a governed write told apart: the approval it was held for, or the record it applied to. */
export type Governed<T, A> = { held: true; approval: A } | { held: false; value: T };

/**
 * `outcome: "pending_approval"` with an `approvalId` and the approval as it stands is a held write.
 * The same test as the package's `isPendingApproval`, kept here so that this file runs on its own.
 */
export function governed<T extends object, A extends { approvalId: string }>(
  answer: T | { outcome: "pending_approval"; approvalId: string; approval: A },
): Governed<T, A> {
  const a = answer as { outcome?: unknown; approvalId?: unknown; approval?: unknown };
  if (a.outcome === "pending_approval" && typeof a.approvalId === "string" && a.approval)
    return { held: true, approval: a.approval as A };
  return { held: false, value: answer as T };
}

/* ------------------------------------------------------------------------------ refusals */

/**
 * Which refusal a decision or a withdrawal got, in the catalogue's words (`oversight.approvals.refused.<key>`).
 * Read by the shape of the error, which is what the package's `ApiError` carries.
 *
 *   same_approver     the official who asked, or who already decided another step
 *   not_your_step     the step is not theirs (their role, reach or the named official)
 *   not_requester     a withdrawal by anyone but the official who asked
 *   approval_closed   already approved, declined or withdrawn
 *   approval_expired  the seven days ran out
 *   stale_revision    someone decided since the view this was made from
 *   approval_pending  another approval already waits on the same record
 *   reason            the reason is too short to decline, too long, or holds a person
 */
export type ApprovalRefusal =
  | "same_approver"
  | "not_your_step"
  | "not_requester"
  | "approval_closed"
  | "approval_expired"
  | "stale_revision"
  | "approval_pending"
  | "reason";

const REFUSALS: readonly ApprovalRefusal[] = [
  "same_approver",
  "not_your_step",
  "not_requester",
  "approval_closed",
  "approval_expired",
  "approval_pending",
];

interface ErrorLike {
  code?: unknown;
  reason?: unknown;
  details?: unknown;
  kind?: unknown;
}

export function approvalRefusalOf(error: unknown): ApprovalRefusal | null {
  if (typeof error !== "object" || error === null) return null;
  const e = error as ErrorLike;
  if (e.kind === "cancelled") return null;
  if (e.code === "aborted") return "stale_revision";
  if (e.code === "invalid_argument") {
    const fields = Array.isArray(e.details)
      ? (e.details as { field?: unknown }[]).map((d) => d?.field)
      : [];
    return fields.includes("reason") ? "reason" : null;
  }
  return REFUSALS.find((r) => r === e.reason) ?? null;
}

/** Whether the approval reached its end (so the sheet reloads it and says so, rather than retrying). */
export const isEndedRefusal = (refusal: ApprovalRefusal | null): boolean =>
  refusal === "approval_closed" || refusal === "approval_expired";

/* ------------------------------------------------------------------------ what is governed */

/** The words of an action a chain governs (`oversight.approvals.governs.<key>`): one key per action. */
export const GOVERNS_KEYS: readonly GovernedAction[] = [
  "notice",
  "warning",
  "fine",
  "measure",
  "suspension",
  "close_case",
  "approve_request",
  "change_standard",
  "publish_pack",
];

/**
 * Which rule governs an action now, from `listApprovalRules`: the chain, built in or added, that
 * holds it. `governed` false is a rule written down but not on yet (governing is off), so the action
 * still applies at once.
 */
export interface RuleLine {
  governs: GovernedAction;
  /** "built_in" or the added chain's name. */
  source: { kind: "built_in"; chain: string } | { kind: "added"; name: string };
  governed: boolean;
}

/** One line per action, the added chain over the built-in ones the way the server chose them. */
export function ruleLinesOf(
  rules: readonly {
    action: { governs: GovernedAction };
    source: { kind: "built_in"; chain: string } | { kind: "added"; name: string };
    governed: boolean;
  }[],
): RuleLine[] {
  return rules.map((r) => ({ governs: r.action.governs, source: r.source, governed: r.governed }));
}

/** The actions no rule governs: they apply at once. */
export function ungoverned(lines: readonly RuleLine[]): GovernedAction[] {
  const named = new Set(lines.map((l) => l.governs));
  return GOVERNS_KEYS.filter((g) => !named.has(g));
}

/** The actions an added chain can still be bound to: the options the server lists, minus ones another added chain holds. */
export function freeActions(
  options: readonly GovernedAction[],
  added: readonly { governs?: GovernedAction }[],
): GovernedAction[] {
  const taken = new Set(added.map((c) => c.governs).filter((g): g is GovernedAction => !!g));
  return options.filter((g) => !taken.has(g));
}
