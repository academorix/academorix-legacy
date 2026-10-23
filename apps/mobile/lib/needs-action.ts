import type { ExpenseView } from "@academorix/api";
import { APPROVAL_KINDS, type Approval, type ApprovalKind, type Money } from "@academorix/domain";

/*
 * Staff Inbox "Needs action" (spec 054 D6, Requirement 5): approvals and submitted expenses in one
 * list, oldest first. Presentation only: whether the caller may decide comes from the server's
 * `can.decide` / `can.blocker` (D4), never recomputed here.
 */

export type NeedsActionItem = {
  type: "approval" | "expense";
  /** Approval id (`refund:rfd_…`) or expense id. */
  id: string;
  /** Approval kind; null for an expense. */
  kind: ApprovalKind | null;
  title: string;
  summary: string;
  requestedByName: string;
  requestedAt: string;
  amount: Money | null;
  /** When it goes over its SLA (`ApprovalKindInfo.slaHours`); null when the kind has none. */
  dueAt: string | null;
  decide: boolean;
  blocker: string | null;
  /** OD-12: approving asks to confirm the amount (over the academy's approval threshold). */
  confirmAmount: boolean;
};

export function approvalItem(a: Approval): NeedsActionItem {
  const due = new Date(a.requestedAt).getTime() + APPROVAL_KINDS[a.kind].slaHours * 3_600_000;
  return {
    type: "approval",
    id: a.id,
    kind: a.kind,
    title: a.title,
    summary: a.summary,
    requestedByName: a.requestedByName,
    requestedAt: a.requestedAt,
    amount: a.amount,
    dueAt: new Date(due).toISOString(),
    decide: a.can.decide,
    blocker: a.can.blocker,
    // OD-12: refunds keep no confirm step until the owner adds `approvals.refundConfirmMinor`.
    confirmAmount: false,
  };
}

export function expenseItem(e: ExpenseView): NeedsActionItem {
  return {
    type: "expense",
    id: e.id,
    kind: null,
    title: e.category.name,
    summary: [e.payee.name, e.description].filter(Boolean).join(" · "),
    requestedByName: e.submittedByName,
    requestedAt: e.submittedAt,
    amount: e.total,
    dueAt: null,
    decide: e.can.decide,
    blocker: e.can.blocker,
    confirmAmount: e.overThreshold,
  };
}

/** One list: approvals plus `submitted` expenses, oldest first. */
export function needsAction(
  approvals: readonly Approval[],
  expenses: readonly ExpenseView[],
): NeedsActionItem[] {
  return [
    ...approvals.map(approvalItem),
    ...expenses.filter((e) => e.status === "submitted").map(expenseItem),
  ].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt) || a.id.localeCompare(b.id));
}

export type SlaState = "overdue" | "due_soon" | "on_time";

/** Due soon = inside the last quarter of the SLA. */
export function slaState(item: Pick<NeedsActionItem, "requestedAt" | "dueAt">, now: Date) {
  if (!item.dueAt) return null;
  const due = new Date(item.dueAt).getTime();
  const left = due - now.getTime();
  if (left <= 0) return "overdue";
  return left <= (due - new Date(item.requestedAt).getTime()) / 4 ? "due_soon" : "on_time";
}

export type DecisionStep = "blocked" | "reason_required" | "confirm_amount" | "send";

/** What happens next when the member taps approve or reject (Requirement 5.3, 5.4). */
export function decisionStep(
  item: Pick<NeedsActionItem, "decide" | "confirmAmount">,
  approve: boolean,
  reason: string,
): DecisionStep {
  if (!item.decide) return "blocked";
  if (!approve) return reason.trim() ? "send" : "reason_required";
  return item.confirmAmount ? "confirm_amount" : "send";
}
