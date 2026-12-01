import type { withTenant } from "@academorix/db";

import { coded } from "#lib/errors";
import {
  AssignmentRow,
  AvailabilityRow,
  LeaveRequestRow,
  ShiftRow,
} from "../../../database/entities/entities";
import {
  leaveRangeOfShift,
  shiftAvailable,
  type AvailabilityWindow,
} from "../functions/rules-eligibility.function";
import { windowsOverlap } from "../functions/rules.function";

/*
 * Can this staff member work this shift? The one place that decides, for a manager's assignment
 * and for a swap or cover being approved or accepted without approval. Reads inside the caller's
 * `withTenant` transaction (so an approval re-checks and reassigns atomically). Refusals:
 *
 *   workforce_taker_on_leave      approved leave covers a day the shift touches
 *   workforce_taker_unavailable   the person's availability windows rule the shift out
 *   workforce_taker_has_overlap   another live assignment overlaps (not counting `ignoreShiftIds`)
 *
 * Exported signature (keep this block current):
 *   assertCanWork(em, staffId: string, shift: { id; startsAt: Date; endsAt: Date },
 *                 opts: { timeZone: string; ignoreShiftIds?: readonly string[] }): Promise<void>
 *   `timeZone` comes from `readAcademy()` in venues.ts. In a swap, pass the shifts being exchanged
 *   in `ignoreShiftIds` so the shift the taker gives away does not count as an overlap.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

export interface ShiftSpan {
  id: string;
  startsAt: Date;
  endsAt: Date;
}

export async function assertCanWork(
  em: Em,
  staffId: string,
  shift: ShiftSpan,
  opts: { timeZone: string; ignoreShiftIds?: readonly string[] },
): Promise<void> {
  const range = leaveRangeOfShift(shift.startsAt, shift.endsAt, opts.timeZone);
  const onLeave = await em.count(LeaveRequestRow, {
    staffId: staffId as never,
    state: "approved",
    fromDate: { $lte: range.to },
    toDate: { $gte: range.from },
  });
  if (onLeave > 0)
    throw coded.failedPrecondition("workforce_taker_on_leave", "that person is on approved leave");

  const windows: AvailabilityWindow[] = (
    await em.find(AvailabilityRow, { staffId: staffId as never })
  ).map((w) => ({
    kind: w.kind as AvailabilityWindow["kind"],
    weekday: w.weekday ?? null,
    onDate: w.onDate ?? null,
    fromMinute: w.fromMinute,
    toMinute: w.toMinute,
    available: w.available,
  }));
  if (!shiftAvailable(windows, shift.startsAt, shift.endsAt, opts.timeZone))
    throw coded.failedPrecondition(
      "workforce_taker_unavailable",
      "that person is not available at that time",
    );

  const ignore = new Set([shift.id, ...(opts.ignoreShiftIds ?? [])]);
  const live = await em.find(AssignmentRow, {
    staffId: staffId as never,
    status: { $ne: "released" },
  });
  const ids = live.map((a) => a.shiftId as string).filter((id) => !ignore.has(id));
  if (ids.length === 0) return;
  const others = await em.find(ShiftRow, {
    id: { $in: ids as never[] },
    status: { $ne: "cancelled" },
    startsAt: { $lt: shift.endsAt },
    endsAt: { $gt: shift.startsAt },
  });
  if (
    others.some((o) =>
      windowsOverlap(
        { start: shift.startsAt, end: shift.endsAt },
        { start: o.startsAt, end: o.endsAt },
      ),
    )
  )
    throw coded.failedPrecondition(
      "workforce_taker_has_overlap",
      "that person already has a shift at that time",
    );
}
