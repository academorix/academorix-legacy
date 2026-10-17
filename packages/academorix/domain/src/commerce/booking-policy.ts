import type { Iso } from "../ids";
import type { AttendanceStatus } from "../schedule";

/*
 * Booking policy (spec 058 §3, §5.4): the cancellation deadline and what a cancel, no-show,
 * excused absence or academy cancellation does to the units and money. A booking always applies
 * the published policy version locked on it (AC-07); the defaults are the settings keys.
 */

export type UnitOutcome = "release" | "forfeit";
export type ExtrasMode = "preauthorized" | "review" | "strict";

export interface BookingPolicy {
  /** `booking.cancelWindowHours`: cancel at least this long before the start to get units back. */
  cancelWindowHours: number;
  lateCancel: UnitOutcome;
  noShow: UnitOutcome;
  excused: UnitOutcome;
  /** On an academy cancellation units always come back; `make_up` also grants a make-up lot. */
  academyCancel: "release" | "make_up" | "refund";
  /** `booking.holdMinutes`: a reserve not confirmed by then is released by the sweeper. */
  holdMinutes: number;
  /** `credits.expiryDays`: default validity of a pack or make-up lot. */
  creditExpiryDays: number;
  /** `funding.parentOverride`. */
  parentOverride: boolean;
  /** `extras.mode`. */
  extrasMode: ExtrasMode;
  /** `payg.unpaid`: book PAYG before it is paid, or not. */
  paygUnpaid: "block" | "permit";
}

export const DEFAULT_BOOKING_POLICY: BookingPolicy = {
  cancelWindowHours: 24,
  lateCancel: "forfeit",
  noShow: "forfeit",
  excused: "release",
  academyCancel: "make_up",
  holdMinutes: 10,
  creditExpiryDays: 90,
  parentOverride: false,
  extrasMode: "review",
  paygUnpaid: "block",
};

const HOUR = 3_600_000;

/** The last moment a cancel still returns the units — locked on the booking at quote time. */
export const cancellationDeadline = (startsAt: Iso, p: BookingPolicy): Iso =>
  new Date(Date.parse(startsAt) - p.cancelWindowHours * HOUR).toISOString();

export const holdExpiresAt = (now: Iso, p: BookingPolicy): Iso =>
  new Date(Date.parse(now) + p.holdMinutes * 60_000).toISOString();

export interface CancellationOutcome {
  late: boolean;
  units: UnitOutcome;
  /** PAYG money: back (wallet by default) or kept. Never a second charge. */
  money: "refund" | "keep";
}

/** A family / desk cancel at `now` against the deadline locked on the booking. */
export function cancellationOutcome(
  deadline: Iso,
  now: Iso,
  p: BookingPolicy,
): CancellationOutcome {
  const late = Date.parse(now) > Date.parse(deadline);
  const units = late ? p.lateCancel : "release";
  return { late, units, money: units === "release" ? "refund" : "keep" };
}

export type AttendanceUnitOutcome = "consume" | "consume_direct" | "release" | "forfeit" | "none";

/**
 * What a submitted mark does to the units. Present / late consume the reservation (or fund
 * directly when there was none); absent applies the no-show rule; excused the excused rule.
 */
export function attendanceOutcome(
  mark: AttendanceStatus,
  reserved: boolean,
  p: BookingPolicy,
): AttendanceUnitOutcome {
  if (mark === "present" || mark === "late") return reserved ? "consume" : "consume_direct";
  if (!reserved) return "none";
  return mark === "absent" ? p.noShow : p.excused;
}

/** An academy cancellation: every reservation is released; the policy may add a make-up lot or a PAYG refund. */
export const academyCancelOutcome = (p: BookingPolicy) => ({
  release: true as const,
  makeUp: p.academyCancel === "make_up",
  refund: p.academyCancel === "refund",
});
