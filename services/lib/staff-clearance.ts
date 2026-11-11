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

export type ClearanceCall = (req: {
  staffIds: string[];
}) => Promise<{ staff: { staffId: string; ok: boolean; blockedReason: string | null }[] }>;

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
