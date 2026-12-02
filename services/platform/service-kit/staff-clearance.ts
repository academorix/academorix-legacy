import { NO_ADULT_IN_CHARGE_MESSAGE } from "@academorix/domain";

import type { AuditInput } from "./audit";
import { coded } from "./errors";

/*
 * The staff vetting gate (§14.6, §12.3; row 2.56). Assigning a coach — team coaches (tenancy)
 * and private-session bookings (scheduling) — asks safety's `staffClearance` (synchronous: the
 * assignment needs the authoritative answer now) and refuses with `failed_precondition` carrying
 * safety's coach-safe reason: the credential kind and its status, never a reference number. The
 * caller records the blocked attempt in audit. Session coaches (scheduling create / move) are
 * gated when they aren't the team's own coaches; safety blocks a lapsed coach at session start.
 *
 * The caller passes `safety.staffClearance` itself: Encore attributes a `~encore/clients` call to
 * the service whose file makes it, so a shared lib file can't make it.
 */

export interface BlockedStaff {
  staffId: string;
  reason: string;
}

export type ClearanceCall = (req: { staffIds: string[] }) => Promise<{
  staff: {
    staffId: string;
    ok: boolean;
    blockedReason: string | null;
    /**
     * ACA-1372: may be the adult in charge of a session (18 or over and not a volunteer). Absent
     * from an older answer, which counts as no (fails closed).
     */
    canLead?: boolean;
  }[];
}>;

/** The staff among `staffIds` safety won't clear today (deduped; no call for an empty list). */
export async function blockedStaff(
  staffIds: readonly string[],
  ask: ClearanceCall,
): Promise<BlockedStaff[]> {
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return [];
  const { staff } = await ask({ staffIds: ids });
  return staff
    .filter((s) => !s.ok)
    .map((s) => ({
      staffId: s.staffId,
      reason: s.blockedReason ?? "This coach can't be assigned",
    }));
}

/**
 * Refuse the assignment when any of `staffIds` isn't cleared: `onBlocked` records the attempt
 * (the service's own audit publish), then the first coach's reason is the error.
 */
export async function requireStaffCleared(
  staffIds: readonly string[],
  ask: ClearanceCall,
  onBlocked: (blocked: BlockedStaff[]) => Promise<void>,
): Promise<void> {
  const blocked = await blockedStaff(staffIds, ask);
  if (blocked.length === 0) return;
  await onBlocked(blocked);
  throw coded.failedPrecondition("staff_not_cleared", blocked[0]!.reason);
}

/** The coded refusal when a session would be left without an adult in charge (ACA-1372). */
export const NO_ADULT_IN_CHARGE_CODE = "staff_no_adult_in_charge";

/**
 * ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers are never the only
 * adult in charge of a session. Refuse when none of `staffIds` (the session's whole staff after
 * the change) may be in charge, as safety answers it; `onRefused` records the attempt first. An
 * empty list is left to the caller's own "a session needs a coach" rule. Safety unreachable =
 * the call throws and nothing is written (fails closed).
 */
export async function requireAdultInCharge(
  staffIds: readonly string[],
  ask: ClearanceCall,
  onRefused: (staffIds: string[]) => Promise<void>,
): Promise<void> {
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return;
  const { staff } = await ask({ staffIds: ids });
  if (staff.some((s) => ids.includes(s.staffId) && s.canLead === true)) return;
  await onRefused(ids);
  throw coded.failedPrecondition(NO_ADULT_IN_CHARGE_CODE, NO_ADULT_IN_CHARGE_MESSAGE);
}

/** The `staff.assignment_blocked` audit for a session left without an adult in charge. */
export function noAdultAudit(
  scopePath: string,
  assignment: "session" | "private_session",
  staffIds: readonly string[],
): AuditInput {
  return {
    action: "staff.assignment_blocked",
    scopePath,
    target: { type: "staff", id: staffIds[0]! },
    changes: [
      { field: "assignment", after: assignment, class: "public" },
      { field: "blockedStaff", after: staffIds.length, class: "public" },
      { field: "rule", after: "adult_in_charge", class: "public" },
    ],
    reason: NO_ADULT_IN_CHARGE_MESSAGE,
  };
}

/** The `staff.assignment_blocked` audit for a refused attempt (kind + status, never a reference). */
export function blockedAudit(
  scopePath: string,
  assignment: "team" | "session" | "private_session",
  blocked: readonly BlockedStaff[],
): AuditInput {
  return {
    action: "staff.assignment_blocked",
    scopePath,
    target: { type: "staff", id: blocked[0]!.staffId },
    changes: [
      { field: "assignment", after: assignment, class: "public" },
      { field: "blockedStaff", after: blocked.length, class: "public" },
    ],
    reason: blocked.map((b) => b.reason).join("; "),
  };
}
