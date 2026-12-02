/**
 * @file staff-standing.service.ts
 * @description Reads of the staff standing (ACA-1372): who is a volunteer or under 18, by staff id
 * or by user id, inside the caller's academy transaction.
 *
 * Purpose: one place every safety read of the rule goes through: the vetting gate's `canLead`
 * (`staffClearance`), the session start (`advanceSession`) and the safeguarding case reads and
 * shares (`safety_admin/actions/console.action.ts`). The rule itself is `@academorix/domain`
 * `safety/staff-standing.ts`; this only maps rows onto it.
 * Boundary: runs inside `withTenant` (RLS scopes every read to the caller's academy); ids only.
 * Governing contract: Linear ACA-1372 (CTO ruling 27 Nov, final 2 Dec).
 */
import { canBeInCharge, isLimitedStaff, type StaffStanding } from "@academorix/domain";

import { StaffRow, StaffStandingRow } from "../../../database/entities/entities";
import type { Em } from "../../read_model/services/core.service";

/** The recorded standing of each of `staffIds` (a staff member with no row is absent). */
export async function standingsOf(
  em: Em,
  staffIds: readonly string[],
): Promise<Map<string, StaffStanding>> {
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return new Map();
  const rows = await em.find(StaffStandingRow, { staffId: { $in: ids as never[] } });
  return new Map(
    rows.map((r) => [r.staffId as string, { volunteer: r.volunteer, adultOn: r.adultOn ?? null }]),
  );
}

/** Which of `staffIds` may be the adult in charge of a session on `day`. */
export async function inChargeOf(
  em: Em,
  staffIds: readonly string[],
  day: string,
): Promise<Map<string, boolean>> {
  const standing = await standingsOf(em, staffIds);
  return new Map(staffIds.map((id) => [id, canBeInCharge(standing.get(id), day)]));
}

/**
 * The users among `userIds` the ruling limits on `day` (a volunteer or under 18 on any of their
 * staff records in this academy): they never read or are given a safeguarding case.
 */
export async function limitedUsers(
  em: Em,
  userIds: readonly string[],
  day: string,
): Promise<Set<string>> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (ids.length === 0) return new Set();
  const staff = await em.find(StaffRow, { userId: { $in: ids as never[] } });
  const standing = await standingsOf(
    em,
    staff.map((s) => s.id as string),
  );
  return new Set(
    staff
      .filter((s) => isLimitedStaff(standing.get(s.id as string), day))
      .map((s) => s.userId as string),
  );
}

/** Whether `userId` is limited on `day` (see `limitedUsers`). */
export async function isLimitedUser(em: Em, userId: string, day: string): Promise<boolean> {
  return (await limitedUsers(em, [userId], day)).has(userId);
}
