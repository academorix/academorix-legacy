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

/**
 * The staff Inbox tab's badge (spec 054 D6, "one badge to watch"): how many requests wait for a
 * decision, capped at "99+"; null while nothing waits (or the lists have not loaded), so the
 * badge is hidden rather than showing 0.
 */
export function needsActionBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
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

/*
 * What the Today and Inbox PREVIEWS of "Needs action" may say (F44, AGENTS.md PII table). The server's
 * title and summary for some kinds carry a child's name, a document's type, a family's name or a free-text
 * reason ("Verify passport · Sara Ali", "Play up · Sara Ali", "Transfer · Sara Ali", "Discount 50 · Al Ali
 * family", a leave reason, an expense's description). A child's name is for the child's coaches and
 * guardians, a document's type can reveal a medical or identity file, and a preview sits on the screen
 * everyone on the device sees at a glance. So a preview keeps only the kind, who asked and when, the SLA
 * word and the amount (all in the row's footer / trailing parts); the title and summary appear inside the
 * sheet, behind a tap and the server's own checks. The full "Needs action" list (a deliberate screen)
 * is unchanged.
 *
 *   full   title and summary have no person or free text: refund, extra session
 *   title  the title has none, the summary does: coach clash (a time range), expense (the category)
 *   kind   the title names a person or a document: play up, transfer, document, discount, leave
 */
const PREVIEW_FULL: readonly ApprovalKind[] = ["refund", "extra_session"];
const PREVIEW_TITLE: readonly ApprovalKind[] = ["schedule_conflict"];

export type PreviewText = { title: string; subtitle: string };

/** `kindLabel` is the kind's word in the member's language (from the catalogue). */
export function previewText(
  item: Pick<NeedsActionItem, "type" | "kind" | "title" | "summary">,
  kindLabel: string,
): PreviewText {
  if (item.type === "expense") return { title: item.title || kindLabel, subtitle: kindLabel };
  const kind = item.kind;
  if (kind && PREVIEW_FULL.includes(kind))
    return { title: item.title || kindLabel, subtitle: item.summary || kindLabel };
  if (kind && PREVIEW_TITLE.includes(kind))
    return { title: item.title || kindLabel, subtitle: kindLabel };
  return { title: kindLabel, subtitle: "" };
}
