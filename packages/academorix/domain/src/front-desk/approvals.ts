/**
 * Front desk (M9) — the approvals inbox: ONE list of everything waiting for a decision,
 * across modules. It is a read model, never a second store: each row points at the record
 * its module owns (a refund, a transfer, a document…) and a decision is carried out by
 * that module's own API, under that module's own permission. The inbox only aggregates,
 * sorts and links.
 */
import type { Money } from "../billing/billing";
import type { Iso } from "../core/ids";
import { isWithin } from "../platform/tenancy";

export type ApprovalKind =
  | "refund"
  | "transfer"
  | "playing_up"
  | "discount"
  | "document"
  | "leave"
  | "schedule_conflict"
  /** Spec 058 E.28: an extra session waiting for staff review (commerce `extra-session-changed`). */
  | "extra_session";

export interface ApprovalKindInfo {
  kind: ApprovalKind;
  label: string;
  /** Plural, for filters and counts. */
  plural: string;
  /** The module that owns the record (and the decision). */
  module: "M2" | "M5" | "M6" | "M7" | "M8";
  /** Hours before a waiting request is overdue. */
  slaHours: number;
}

export const APPROVAL_KINDS: Readonly<Record<ApprovalKind, ApprovalKindInfo>> = {
  refund: { kind: "refund", label: "Refund", plural: "Refunds", module: "M6", slaHours: 48 },
  transfer: {
    kind: "transfer",
    label: "Transfer",
    plural: "Transfers",
    module: "M2",
    slaHours: 72,
  },
  playing_up: {
    kind: "playing_up",
    label: "Playing-up override",
    plural: "Playing-up overrides",
    module: "M2",
    slaHours: 72,
  },
  discount: {
    kind: "discount",
    label: "Discount request",
    plural: "Discount requests",
    module: "M7",
    slaHours: 48,
  },
  document: {
    kind: "document",
    label: "Document verification",
    plural: "Documents",
    module: "M2",
    slaHours: 24,
  },
  leave: {
    kind: "leave",
    label: "Leave request",
    plural: "Leave requests",
    module: "M8",
    slaHours: 72,
  },
  schedule_conflict: {
    kind: "schedule_conflict",
    label: "Coach clash",
    plural: "Coach clashes",
    module: "M5",
    slaHours: 24,
  },
  extra_session: {
    kind: "extra_session",
    label: "Extra session",
    plural: "Extra sessions",
    module: "M6",
    slaHours: 48,
  },
};

export const APPROVAL_KIND_ORDER: readonly ApprovalKind[] = [
  "refund",
  "transfer",
  "playing_up",
  "discount",
  "document",
  "leave",
  "schedule_conflict",
  "extra_session",
];

export interface Approval {
  /** `<kind>:<source id>` — stable across refreshes. */
  id: string;
  kind: ApprovalKind;
  /** The owning record's id (`rfd_…`, `trf_…`, `doc_…`). */
  sourceId: string;
  title: string;
  /** One line of context ("Adam Mansoori · U10 Boys → U12 Boys"). */
  summary: string;
  requestedByName: string;
  requestedAt: Iso;
  amount: Money | null;
  athlete: { id: string; name: string } | null;
  /** Where the record lives in the console. */
  href: string;
  /** Over the SLA for its kind. */
  overdue: boolean;
  /** High: over a money threshold, a safeguarding-adjacent document, an expiring date. */
  priority: "high" | "normal";
  /** The caller may decide it here; else `blocker` says why. */
  can: { decide: boolean; blocker: string | null };
  /** Rejecting needs a note (the requester or the family sees it). */
  noteRequiredToReject: boolean;
}

export const approvalId = (kind: ApprovalKind, sourceId: string) => `${kind}:${sourceId}`;

export function parseApprovalId(id: string): { kind: ApprovalKind; sourceId: string } | null {
  const i = id.indexOf(":");
  if (i < 0) return null;
  const kind = id.slice(0, i) as ApprovalKind;
  const sourceId = id.slice(i + 1);
  if (!(kind in APPROVAL_KINDS) || !sourceId) return null;
  return { kind, sourceId };
}

export function isApprovalOverdue(kind: ApprovalKind, requestedAt: Iso, now: Date): boolean {
  return (
    now.getTime() - new Date(requestedAt).getTime() > APPROVAL_KINDS[kind].slaHours * 3_600_000
  );
}

/** Inbox order: high priority first, then overdue, then oldest first. */
export function sortApprovals<
  A extends Pick<Approval, "priority" | "overdue" | "requestedAt" | "id">,
>(rows: readonly A[]): A[] {
  return [...rows].sort(
    (a, b) =>
      (a.priority === "high" ? 0 : 1) - (b.priority === "high" ? 0 : 1) ||
      (a.overdue ? 0 : 1) - (b.overdue ? 0 : 1) ||
      a.requestedAt.localeCompare(b.requestedAt) ||
      a.id.localeCompare(b.id),
  );
}

export function countApprovals(rows: readonly Pick<Approval, "kind" | "overdue" | "can">[]): {
  total: number;
  overdue: number;
  decidable: number;
  byKind: Record<ApprovalKind, number>;
} {
  const byKind = Object.fromEntries(APPROVAL_KIND_ORDER.map((k) => [k, 0])) as Record<
    ApprovalKind,
    number
  >;
  for (const r of rows) byKind[r.kind] += 1;
  return {
    total: rows.length,
    overdue: rows.filter((r) => r.overdue).length,
    decidable: rows.filter((r) => r.can.decide).length,
    byKind,
  };
}

/** Why the decision can't be recorded, or null. */
export function checkApprovalDecision(
  a: Pick<Approval, "can" | "noteRequiredToReject">,
  approve: boolean,
  note: string | null | undefined,
): string | null {
  if (!a.can.decide) return a.can.blocker ?? "You can't decide this request";
  if (!approve && a.noteRequiredToReject && !note?.trim()) return "Say why it's declined";
  return null;
}

// ───────────────────────── coach clash across branches (blueprint D3) ─────────────────────────

/**
 * The branch a session belongs to: the parent of its team node.
 * shortcut: assumes a session sits on a team node directly under its branch; upgrade to the
 * session's `branchScopeId` path once scheduling exposes it on `sessionInfo`.
 */
export function clashBranchPath(sessionScopePath: string): string {
  const i = sessionScopePath.lastIndexOf(".");
  return i < 0 ? sessionScopePath : sessionScopePath.slice(0, i);
}

/** A grant at, above or under the branch — its managers, its head coaches and the academy's. */
export function reachesBranch(grantedPaths: readonly string[], branchPath: string): boolean {
  return grantedPaths.some((g) => isWithin(g, branchPath) || isWithin(branchPath, g));
}

export interface ScheduleConflictDraft {
  /** The requester's (blocked) session's team node — inside their grants. */
  requesterScopePath: string;
  /** The earlier session that holds the coach. */
  otherScopePath: string;
  resolution: string;
  /** For `move`: where the earlier session would go. */
  start?: Iso | null;
  end?: Iso | null;
}

/**
 * Why a coach-clash escalation can't be raised, or null. Only a clash across two branches is
 * escalated; inside one branch its own staff move the session from the schedule.
 */
export function checkScheduleConflictDraft(d: ScheduleConflictDraft): string | null {
  if (d.resolution !== "move" && d.resolution !== "cancel")
    return "Choose whether the other session moves or is cancelled";
  if (clashBranchPath(d.requesterScopePath) === clashBranchPath(d.otherScopePath))
    return "Both sessions are in the same branch — move it from the schedule";
  if (d.resolution === "move") {
    const s = Date.parse(d.start ?? "");
    const e = Date.parse(d.end ?? "");
    if (Number.isNaN(s) || Number.isNaN(e) || e <= s)
      return "Give the new time for the other session";
  }
  return null;
}

/**
 * What a viewer reads of a coach clash. Staff reaching the requesting branch see the whole
 * request; staff of the other branch only its title (the slot's time) and the proposed change —
 * never the requester's reason or name. Neither branch learns more of the other than the slot.
 */
export function scheduleConflictView(
  r: {
    summary: string;
    requestedByName: string;
    publicSummary: string;
    requesterBranchPath: string;
  },
  grantedPaths: readonly string[],
): { summary: string; requestedByName: string } {
  return reachesBranch(grantedPaths, r.requesterBranchPath)
    ? { summary: r.summary, requestedByName: r.requestedByName }
    : { summary: r.publicSummary, requestedByName: "Another branch" };
}
