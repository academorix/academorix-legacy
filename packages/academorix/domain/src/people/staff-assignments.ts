/**
 * Staff assignments and transfers (M8, gap audit G4, blueprint §9.1). A staff member works in
 * one branch at a time with a role; the history is a list of effective-dated assignments that
 * never overlap. Moving branch is a transfer: requested → approved → completed (or rejected /
 * cancelled), the same state machine as an athlete transfer. Completing never rewrites history:
 * the current assignment closes the day before the effective date and a new one opens on it.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import { isIsoDate, TRANSFER_TRANSITIONS, type TransferStatus } from "./athletes";

export type StaffAssignmentRole =
  | "head_coach"
  | "coach"
  | "assistant_coach"
  | "front_desk"
  | "admin";

export const STAFF_ASSIGNMENT_ROLES: readonly StaffAssignmentRole[] = [
  "head_coach",
  "coach",
  "assistant_coach",
  "front_desk",
  "admin",
];

export interface StaffAssignment {
  id: Id<"staffAssignment">;
  staffId: Id<"staff">;
  branchScopeId: Id<"scope">;
  role: StaffAssignmentRole;
  effectiveFrom: IsoDate;
  /** Last day in the branch (inclusive); null while current. */
  effectiveTo: IsoDate | null;
  /** The transfer that opened it, if any. */
  transferId: Id<"staffTransfer"> | null;
}

export interface StaffTransfer {
  id: Id<"staffTransfer">;
  staffId: Id<"staff">;
  fromAssignmentId: Id<"staffAssignment">;
  fromBranchScopeId: Id<"scope">;
  toBranchScopeId: Id<"scope">;
  role: StaffAssignmentRole;
  effectiveOn: IsoDate;
  reason: string;
  status: TransferStatus;
  requestedBy: Id<"user">;
  requestedAt: Iso;
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  decisionNote: string | null;
  completedAt: Iso | null;
}

export const OPEN_STAFF_TRANSFER_STATUSES: readonly TransferStatus[] = ["requested", "approved"];

/** The day before an ISO date (UTC calendar arithmetic; dates carry no zone). */
export function dayBefore(d: IsoDate): IsoDate {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/** The assignment in effect on `on`, or null. */
export function assignmentOn<A extends Pick<StaffAssignment, "effectiveFrom" | "effectiveTo">>(
  assignments: readonly A[],
  on: IsoDate,
): A | null {
  return (
    assignments.find(
      (a) => a.effectiveFrom <= on && (a.effectiveTo === null || a.effectiveTo >= on),
    ) ?? null
  );
}

/** The open-ended (current or future) assignment, or null. */
export const openAssignment = <A extends Pick<StaffAssignment, "effectiveTo">>(
  assignments: readonly A[],
): A | null => assignments.find((a) => a.effectiveTo === null) ?? null;

/** Why a first assignment can't be recorded, or null. Later moves are transfers. */
export function checkFirstAssignment(input: {
  assignments: readonly Pick<StaffAssignment, "effectiveTo">[];
  role: string;
  effectiveFrom: string;
}): string | null {
  if (openAssignment(input.assignments))
    return "Already assigned to a branch — use a transfer to move them";
  if (!(STAFF_ASSIGNMENT_ROLES as readonly string[]).includes(input.role))
    return "role is head_coach, coach, assistant_coach, front_desk or admin";
  if (!isIsoDate(input.effectiveFrom)) return "Start date must be a date (YYYY-MM-DD)";
  return null;
}

/** Why the transfer can't be requested, or null. */
export function checkStaffTransferRequest(input: {
  current: Pick<StaffAssignment, "id" | "branchScopeId" | "effectiveFrom"> | null;
  toBranchScopeId: string;
  role: string;
  transfers: readonly Pick<StaffTransfer, "status">[];
  effectiveOn: string;
  today: IsoDate;
  reason: string;
}): string | null {
  if (!input.current) return "Assign them to a branch first";
  if (input.current.branchScopeId === input.toBranchScopeId)
    return "They already work in that branch";
  if (input.transfers.some((t) => OPEN_STAFF_TRANSFER_STATUSES.includes(t.status)))
    return "A transfer is already open";
  if (!(STAFF_ASSIGNMENT_ROLES as readonly string[]).includes(input.role))
    return "role is head_coach, coach, assistant_coach, front_desk or admin";
  if (!isIsoDate(input.effectiveOn)) return "Effective date must be a date (YYYY-MM-DD)";
  if (input.effectiveOn < input.today) return "The effective date can't be in the past";
  if (input.effectiveOn <= input.current.effectiveFrom)
    return "A transfer must take effect after the current assignment started";
  if (!input.reason.trim()) return "A reason is required";
  if (input.reason.trim().length > 200) return "Keep the reason under 200 characters";
  return null;
}

/** Why the transfer can't move to `to`, or null. */
export function checkStaffTransferTransition(
  t: Pick<StaffTransfer, "status">,
  to: TransferStatus,
): string | null {
  return TRANSFER_TRANSITIONS[t.status].includes(to)
    ? null
    : `A ${t.status} transfer can't be ${to}`;
}

/** Whether an approved transfer is due on `today` (the sweep completes it). */
export const staffTransferDue = (
  t: Pick<StaffTransfer, "status" | "effectiveOn">,
  today: IsoDate,
): boolean => t.status === "approved" && t.effectiveOn <= today;

/**
 * Completing: the source assignment ends the day before the effective date, a new one opens on
 * it in the target branch with the transfer's role. Identity and history are never rewritten.
 */
export function planStaffTransferCompletion(
  t: Pick<StaffTransfer, "id" | "staffId" | "toBranchScopeId" | "role" | "effectiveOn">,
  from: StaffAssignment,
  newAssignmentId: Id<"staffAssignment">,
): { closed: StaffAssignment; opened: StaffAssignment } {
  return {
    closed: { ...from, effectiveTo: dayBefore(t.effectiveOn) },
    opened: {
      id: newAssignmentId,
      staffId: t.staffId,
      branchScopeId: t.toBranchScopeId,
      role: t.role,
      effectiveFrom: t.effectiveOn,
      effectiveTo: null,
      transferId: t.id,
    },
  };
}

// ───────────────────────── schedule clashes before approval (blueprint D3, ACA-448) ─────────────────────────

/** One scheduled session the moving staff member coaches, as the clash check reads it. */
export interface TransferClashSession {
  id: string;
  title: string;
  start: Iso;
  end: Iso;
  /** The session belongs to the branch the staff member moves to. */
  inTarget: boolean;
}

/** A session in the new branch that overlaps one they still coach elsewhere. */
export interface TransferClash {
  session: TransferClashSession;
  other: TransferClashSession;
}

/**
 * The D3 clash check a transfer runs before approval: from the effective date on, a coach can't
 * be in two places, so every session of the new branch that overlaps a session they still coach
 * in another branch is a clash (half-open ranges: one ending as the next starts is not). Pure;
 * scheduling reads the sessions, tenancy refuses the approval with this list. Earliest first.
 */
export function staffTransferClashes(sessions: readonly TransferClashSession[]): TransferClash[] {
  const target = sessions.filter((s) => s.inTarget);
  const others = sessions.filter((s) => !s.inTarget);
  const out: TransferClash[] = [];
  for (const session of target)
    for (const other of others)
      if (session.start < other.end && other.start < session.end) out.push({ session, other });
  return out.sort(
    (a, b) =>
      a.session.start.localeCompare(b.session.start) || a.other.start.localeCompare(b.other.start),
  );
}
